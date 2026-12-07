import { ManageConductRules1795161636000 } from '../../core/database/migrations/1795161636000-ManageConductRules';
import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ApolloDriver } from '@nestjs/apollo';
import { ConfigService } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { UsersService } from '../users/services/users.service';
import { ConductResolver } from './conduct.resolver';
import { CreateConductDecisions1795161609000 } from '../../core/database/migrations/1795161609000-CreateConductDecisions';
import { LinkConductDecisionToSupportCase1795161629000 } from '../../core/database/migrations/1795161629000-LinkConductDecisionToSupportCase';
import { ConductAccountRole } from './conduct.dto';
import { assertConductAllowed, readMonthlyConductBalance } from './conduct-gate';
import { ConductService } from './conduct.service';
import { NotificationDeliveryService } from '../notifications/services/notification-delivery.service';
import { NotificationPushDispatcher } from '../notifications/services/notification-push-dispatcher.service';

const port = Number(process.env.ROUTESHARE_CONDUCT_TEST_PORT);
(port ? describe : describe.skip)('local conduct ledger', () => {
  const db = new DataSource({ type: 'postgres', host: '127.0.0.1', port, username: 'conduct_test', database: 'postgres' });
  const subject = randomUUID(), driver = randomUUID(), admin = randomUUID();
  const role = ConductAccountRole.PASSENGER;
  const delivery = new NotificationDeliveryService({ enqueueCreated: jest.fn() } as unknown as NotificationPushDispatcher);
  const service = new ConductService(db, delivery);
  const cases = Array.from({ length: 3 }, () => ({ tripId: randomUUID(), bookingId: randomUUID() }));
  let app: INestApplication;
  const secret = randomUUID();
  const jwt = new JwtService({ secret });
  beforeAll(async () => {
    await db.initialize();
    await db.query(`CREATE TABLE users(id uuid PRIMARY KEY); CREATE TABLE trips(id uuid PRIMARY KEY,driver_id uuid,status text);
      CREATE TABLE bookings(id uuid PRIMARY KEY, trip_id uuid,passenger_id uuid,status text);
      CREATE TABLE support_cases(id uuid PRIMARY KEY);
      CREATE TABLE driver_violations(driver_id uuid,trip_id uuid,penalty_action text,is_forgiven bool);
      CREATE TABLE notifications(id uuid PRIMARY KEY,event_id uuid,recipient_id uuid,notification_type text,booking_id uuid,trip_id uuid,
      aggregate_version int,title text,body text,recurring_template_id uuid,recurring_enrollment_id uuid,recurring_management_id uuid,support_case_id uuid,
      UNIQUE(event_id,recipient_id,notification_type));
      CREATE TABLE recurring_publication_reminder_expiries(notification_id uuid PRIMARY KEY,expires_at timestamptz);
      CREATE TABLE notification_push_outbox(notification_id uuid PRIMARY KEY,expires_at timestamptz);`);
    await db.query('INSERT INTO users VALUES ($1),($2),($3)', [subject,driver,admin]);
    const runner = db.createQueryRunner();
    try { await new CreateConductDecisions1795161609000().up(runner); } finally { await runner.release(); }
    const linkRunner = db.createQueryRunner();
    try { await new LinkConductDecisionToSupportCase1795161629000().up(linkRunner); await new ManageConductRules1795161636000().up(linkRunner); } finally { await linkRunner.release(); }
    for (const c of cases) {
      await db.query("INSERT INTO trips VALUES($1,$2,'COMPLETED')", [c.tripId,driver]);
      await db.query("INSERT INTO bookings VALUES($1,$2,$3,'COMPLETED')", [c.bookingId,c.tripId,subject]);
    }
    const testing = await Test.createTestingModule({
      imports: [GraphQLModule.forRoot({ driver: ApolloDriver, autoSchemaFile: true })],
      providers: [ConductResolver, JwtStrategy, { provide: ConductService, useValue: service },
        { provide: ConfigService, useValue: { get: () => secret } },
        { provide: UsersService, useValue: { findById: async (id: string) =>
          (id === admin || id === subject || id === driver) ? { id, role: id === admin ? 'ADMIN' : 'USER' } : null } }],
    }).compile();
    app = testing.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.listen(0, '127.0.0.1');
  });
  afterAll(async () => { await app?.close(); if (db.isInitialized) await db.destroy(); });

  async function gql(query: string, variables: object, account?: string) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (account) headers.Authorization = `Bearer ${jwt.sign({ sub: account, role: 'USER' })}`;
    const response = await fetch(`${await app.getUrl()}/graphql`, { method: 'POST', headers, body: JSON.stringify({ query, variables }) });
    return response.json();
  }

  it('serializes rule changes and refuses obsolete or inactive decisions', async () => {
    const input = { code: 'P99', topicId: 'PICKUP', role: 'PASSENGER', title: 'Kiểm tra', guidance: 'Xác minh', points: 2, active: true, expectedVersion: 0, reason: 'Kiểm thử' };
    const mutation = 'mutation Save($input: SaveConductRuleInput!) { saveConductRule(input: $input) { version } }';
    expect((await gql(mutation, { input }, subject)).errors).toBeDefined();
    expect((await gql(mutation, { input }, admin)).data.saveConductRule.version).toBe(1);
    const change = { ...input, expectedVersion: 1, points: 3 };
    const race = await Promise.allSettled([service.saveRule(admin, change), service.saveRule(admin, change)]);
    expect(race.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const decision = { ...cases[0], userId: subject, role, code: input.code, reason: 'Kiểm tra' };
    await expect(service.deduct(admin, decision)).rejects.toThrow(/thay đổi/);
    await service.saveRule(admin, { ...change, expectedVersion: 2, active: false });
    await expect(service.deduct(admin, { ...decision, expectedVersion: 3 })).rejects.toThrow(/không hợp lệ/);
    expect(await db.query("SELECT * FROM conduct_rule_changes WHERE code='P99'")).toHaveLength(3);
  });

  it('enforces owner and Admin permissions through HTTP and exposes a persisted decision and reversal', async () => {
    const tripId = randomUUID();
    await db.query("INSERT INTO trips VALUES($1,$2,'COMPLETED')", [tripId,driver]);
    const input = { userId: driver, role: 'DRIVER', code: 'D04', tripId, reason: 'Lý do đã xác minh', occurredAt: '2026-01-15T02:30:00.000Z' };
    const deduct = 'mutation ($input: DeductConductInput!) { adminDeductConduct(input: $input) }';
    const catalog = 'query { adminConductCatalog { id rules { code role points guidance } } }';
    expect((await gql(catalog, {}, subject)).errors).toBeDefined();
    const topics = (await gql(catalog, {}, admin)).data.adminConductCatalog;
    expect(topics).toHaveLength(7);
    expect(new Set(topics.flatMap((topic: { rules: { code: string }[] }) => topic.rules.map(({ code }) => code))).size).toBe(16);
    expect(topics.find((topic: { id: string }) => topic.id === 'PAYMENT').rules).toEqual([
      { code: 'P06', role: 'PASSENGER', points: 4, guidance: expect.any(String) },
      { code: 'D05', role: 'DRIVER', points: 4, guidance: expect.any(String) },
    ]);
    const mine = 'query { myConductHistory(role: DRIVER) { balance items { id delta reason topicLabel createdAt occurredAt tripId reversedBy } } }';
    const adminRead = 'query ($id: ID!) { adminAccountConduct(userId: $id, role: DRIVER) { balance } }';
    expect((await gql(mine, {})).errors).toBeDefined();
    expect((await gql(adminRead, { id: driver }, subject)).errors).toBeDefined();
    expect((await gql(deduct, { input }, subject)).errors).toBeDefined();
    const caseDeduct = 'mutation ($id: ID!) { adminDeductSupportCaseConduct(caseId: $id, code: "D04", reason: "Đã xác minh") }';
    expect((await gql(caseDeduct, { id: randomUUID() }, subject)).errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    const result = await gql(deduct, { input }, admin);
    expect(result.errors).toBeUndefined();
    const id = result.data.adminDeductConduct;
    const own = await gql(mine, {}, driver);
    expect(own.data.myConductHistory).toMatchObject({ balance: 11, items: [{ id, reason: input.reason, topicLabel: 'Ứng xử và an toàn', delta: -1, tripId, occurredAt: input.occurredAt, createdAt: expect.any(String) }] });
    expect((await gql(mine, {}, subject)).data.myConductHistory.items).toEqual([]);
    expect((await gql(adminRead, { id: driver }, admin)).data.adminAccountConduct.balance).toBe(11);
    const reverse = 'mutation ($id: ID!) { adminReverseConduct(decisionId: $id, reason: "Đã đối chiếu lại") }';
    expect((await gql(reverse, { id }, driver)).errors).toBeDefined();
    const reversed = await gql(reverse, { id }, admin);
    expect(reversed.errors).toBeUndefined();
    expect((await gql(mine, {}, driver)).data.myConductHistory).toMatchObject({ balance: 12, items: [{ delta: 1 }, { id, reversedBy: reversed.data.adminReverseConduct }] });
  });

  it('prevents duplicate and unrelated penalties, isolates roles and restores points once', async () => {
    const input = { userId: subject, role, code: 'P06', reason: 'Lý do hiển thị', ...cases[0] };
    await expect(service.deduct(admin, { ...input, userId: driver })).rejects.toThrow('không khớp');
    const outcomes = await Promise.allSettled([service.deduct(admin, input), service.deduct(admin, input)]);
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    for (const c of cases.slice(1)) await service.deduct(admin, { ...input, ...c });
    const history = await service.history(subject,role,1);
    expect(history.balance).toBe(0);
    expect(history.items).toHaveLength(3);
    expect((await service.history(driver,role,1)).items).toEqual([]);
    await expect(db.transaction((m) => assertConductAllowed(m, subject, role))).rejects.toMatchObject({ code: 'CONDUCT_POINTS_EXHAUSTED' });
    await expect(db.transaction((m) => assertConductAllowed(m, subject, 'DRIVER'))).resolves.toBeUndefined();
    const id = history.items[0].id;
    await service.reverse(admin,id,'Đảo sau khi xác minh lại');
    await expect(service.reverse(admin,id,'Thử lại')).rejects.toThrow('đã được đảo');
    const after = await service.history(subject,role,1);
    expect(after.balance).toBe(4);
    expect(after.items.find((item) => item.id === id)?.reversedBy).toBe(after.items[0].id);
    expect(await db.query('SELECT event_id FROM notifications WHERE recipient_id=$1 AND notification_type=$2 ORDER BY event_id', [subject, 'conduct.passenger']))
      .toEqual(after.items.map((item) => item.id).sort().map((event_id) => ({ event_id })));
    expect(await db.query('SELECT o.notification_id FROM notification_push_outbox o JOIN notifications n ON n.id=o.notification_id WHERE n.recipient_id=$1', [subject])).toHaveLength(4);
    await expect(db.transaction((m) => assertConductAllowed(m, subject, role))).resolves.toBeUndefined();
  });

  it('resets at Vietnam midnight without removing old decisions or crediting old reversals', async () => {
    const userId = randomUUID();
    const previousTrip = randomUUID();
    const currentTrip = randomUUID();
    const previousDecision = randomUUID();
    await db.query('INSERT INTO users VALUES ($1)', [userId]);
    await db.query("INSERT INTO trips VALUES ($1,$3,'COMPLETED'),($2,$3,'COMPLETED')", [previousTrip, currentTrip, userId]);
    await db.query(`INSERT INTO conduct_decisions
      (id,user_id,admin_id,role,trip_id,code,title,delta,reason,created_at,reverses)
      VALUES ($1,$2,$3,'DRIVER',$4,'D05','Thanh toán',-4,'QA','2026-11-30T16:59:59Z',NULL),
             ($5,$2,$3,'DRIVER',$6,'D05','Thanh toán',-4,'QA','2026-11-30T17:00:01Z',NULL),
             ($7,$2,$3,'DRIVER',$4,'D05','Thanh toán',4,'QA','2026-11-30T17:00:02Z',$1)`,
    [previousDecision, userId, admin, previousTrip, randomUUID(), currentTrip, randomUUID()]);
    const balance = (date: string) => readMonthlyConductBalance(db.manager, userId, 'DRIVER', new Date(date));
    await expect(balance('2026-11-30T16:59:59Z')).resolves.toBe(8);
    await expect(balance('2026-11-30T17:00:00Z')).resolves.toBe(12);
    await expect(balance('2026-11-30T17:00:02Z')).resolves.toBe(8);
    await expect(balance('2026-12-31T17:00:00Z')).resolves.toBe(12);
    const history = await service.history(userId, ConductAccountRole.DRIVER, 1);
    expect(history.items).toHaveLength(3);
    expect(history.items.find(({ id }) => id === previousDecision)?.reversedBy).toBe(history.items[0].id);
  });

  it('limits driver publication independently and caps the last deduction', async () => {
    const role = ConductAccountRole.DRIVER;
    for (const code of ['D02', 'D06', 'D05', 'S04']) {
      const tripId = randomUUID();
      await db.query("INSERT INTO trips VALUES($1,$2,'COMPLETED')", [tripId,driver]);
      await service.deduct(admin, { userId: driver, role, code, tripId, reason: 'Đã xác minh' });
    }
    const history = await service.history(driver,role,1);
    expect(history.balance).toBe(0);
    expect(history.items[0].delta).toBe(-3);
    await expect(db.transaction((m) => assertConductAllowed(m, driver, role))).rejects.toMatchObject({ code: 'CONDUCT_POINTS_EXHAUSTED' });
    await expect(db.transaction((m) => assertConductAllowed(m, driver, 'PASSENGER'))).resolves.toBeUndefined();
  });
});
