import { randomUUID } from 'node:crypto';
import { INestApplication, UseGuards, ValidationPipe } from '@nestjs/common';
import { ApolloDriver } from '@nestjs/apollo';
import { ConfigService } from '@nestjs/config';
import { GraphQLModule, Query, Resolver } from '@nestjs/graphql';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppGqlExceptionFilter } from '../../common/filters/gql-exception.filter';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { CreateAccountLocks1795161645000 } from '../../core/database/migrations/1795161645000-CreateAccountLocks';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { NotificationDeliveryService } from '../notifications/services/notification-delivery.service';
import { NotificationPushDispatcher } from '../notifications/services/notification-push-dispatcher.service';
import { UsersService } from '../users/services/users.service';
import { assertAccountOpen, assertTripAcceptsPassengers } from './account-lock-gate';
import { AccountLocksResolver } from './account-locks.resolver';
import { AccountLockService } from './services/account-lock.service';

@Resolver()
@UseGuards(GqlJwtGuard)
class OrdinaryResolver {
  @Query(() => Boolean) ordinary() { return true; }
}

// Needs a disposable PostgreSQL: the suite creates its own schema and drops it afterwards.
const port = Number(process.env.ROUTESHARE_ACCOUNT_LOCK_TEST_PORT);
(port ? describe : describe.skip)('account locks', () => {
  const schema = `account_lock_${randomUUID().replace(/-/g, '')}`;
  const connection = { type: 'postgres' as const, host: '127.0.0.1', port, username: 'lock_test', database: 'lock_test' };
  const setup = new DataSource(connection);
  const db = new DataSource({ ...connection, extra: { options: `-c search_path=${schema},public` } });
  const service = new AccountLockService(db, new NotificationDeliveryService(
    { enqueueCreated: jest.fn().mockResolvedValue(undefined) } as unknown as NotificationPushDispatcher));
  const secret = randomUUID(), jwt = new JwtService({ secret });
  const reason = 'Vi phạm nhiều lần.';
  let app: INestApplication, admin: string;

  const person = async (role = 'USER') => {
    const id = randomUUID();
    await db.query('INSERT INTO users(id,full_name,role) VALUES($1,$2,$3)', [id, `Người ${id.slice(0, 4)}`, role]);
    return id;
  };
  const trip = async (driver: string, status: string) => {
    const id = randomUUID();
    await db.query('INSERT INTO trips VALUES($1,$2,$3)', [id, driver, status]);
    return id;
  };
  const booking = async (tripId: string, passenger: string, status: string, finishedHoursAgo?: number) => {
    const id = randomUUID();
    await db.query(`INSERT INTO bookings(id,trip_id,passenger_id,status,fare_status,total_amount,completed_at)
      VALUES($1,$2,$3,$4,CASE WHEN $5::int IS NULL THEN 'ESTIMATED' ELSE 'FINALIZED' END,20000,clock_timestamp()-$5::int*interval '1 hour')`,
      [id, tripId, passenger, status, finishedHoursAgo ?? null]);
    return id;
  };
  const status = async (id: string) => (await db.query('SELECT status FROM users WHERE id=$1', [id]))[0].status;
  const gql = async (query: string, account: string) => {
    const response = await fetch(`${await app.getUrl()}/graphql`, { method: 'POST', body: JSON.stringify({ query }),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ sub: account })}` } });
    return response.json();
  };

  beforeAll(async () => {
    await setup.initialize();
    await setup.query(`CREATE SCHEMA ${schema}`);
    await db.initialize();
    await db.query(`CREATE TABLE users(id uuid PRIMARY KEY,full_name text,role text,status text DEFAULT 'ACTIVE',updated_at timestamptz);
      CREATE TABLE trips(id uuid PRIMARY KEY,driver_id uuid,status text);
      CREATE TABLE bookings(id uuid PRIMARY KEY,trip_id uuid,passenger_id uuid,status text,fare_status text,total_amount numeric,
        no_payment_reason text,receipt_confirmed_at timestamptz,unpaid_reported_at timestamptz,completed_at timestamptz);
      CREATE TABLE notifications(id uuid PRIMARY KEY,event_id uuid,recipient_id uuid,notification_type text,booking_id uuid,trip_id uuid,
        aggregate_version int,title text,body text,recurring_template_id uuid,recurring_enrollment_id uuid,recurring_management_id uuid,
        support_case_id uuid,wallet_owner_id uuid,CONSTRAINT notifications_subject_check CHECK (true),
        UNIQUE(event_id,recipient_id,notification_type));
      CREATE TABLE recurring_publication_reminder_expiries(notification_id uuid PRIMARY KEY,expires_at timestamptz);
      CREATE TABLE notification_push_outbox(notification_id uuid PRIMARY KEY,expires_at timestamptz);`);
    await db.query("INSERT INTO users(id,full_name,role,status) VALUES($1,'Khoá tay','USER','SUSPENDED')", [randomUUID()]);
    const runner = db.createQueryRunner();
    try { await new CreateAccountLocks1795161645000().up(runner); } finally { await runner.release(); }
    admin = await person('ADMIN');
    const testing = await Test.createTestingModule({
      imports: [GraphQLModule.forRoot({ driver: ApolloDriver, autoSchemaFile: true })],
      providers: [AccountLocksResolver, OrdinaryResolver, JwtStrategy, { provide: AccountLockService, useValue: service },
        { provide: ConfigService, useValue: { get: () => secret } },
        { provide: UsersService, useValue: { findById: async (id: string) => (await db.query('SELECT * FROM users WHERE id=$1', [id]))[0] } }],
    }).compile();
    app = testing.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new AppGqlExceptionFilter());
    await app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.close();
    if (db.isInitialized) await db.destroy();
    if (setup.isInitialized) { await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await setup.destroy(); }
  });

  it('gives accounts suspended by hand an open lock that an admin can end', async () => {
    const [manual] = await db.query("SELECT l.id,l.user_id FROM account_locks l JOIN users u ON u.id=l.user_id WHERE u.full_name='Khoá tay'");
    await service.end(admin, { lockId: manual.id, reason });
    expect(await status(manual.user_id)).toBe('ACTIVE');
  });

  it('locks an idle account at once and unlocks it', async () => {
    const user = await person();
    const lock = await service.request(admin, { userId: user, reason });
    expect(lock).toMatchObject({ state: 'LOCKED', reason });
    expect(await status(user)).toBe('SUSPENDED');
    expect(await service.end(admin, { lockId: lock.id, reason })).toMatchObject({ state: 'UNLOCKED' });
    expect(await status(user)).toBe('ACTIVE');
    const notices = await db.query('SELECT notification_type FROM notifications WHERE recipient_id=$1 AND account_lock_id=$2', [user, lock.id]);
    expect(notices.map((n: { notification_type: string }) => n.notification_type).sort()).toEqual(['account.lock.locked', 'account.lock.unlocked']);
  });

  it.each(['PUBLISHED', 'IN_PROGRESS'])('waits for a driver trip in %s, then locks', async (state) => {
    const driver = await person(), id = await trip(driver, state);
    expect(await service.request(admin, { userId: driver, reason })).toMatchObject({ state: 'PENDING' });
    await service.settle();
    expect(await status(driver)).toBe('ACTIVE');
    await expect(db.transaction((m) => assertAccountOpen(m, driver))).rejects.toMatchObject({ code: 'ACCOUNT_LOCK_REQUESTED' });
    await expect(db.transaction((m) => assertTripAcceptsPassengers(m, driver))).rejects.toMatchObject({ code: 'ACCOUNT_LOCK_REQUESTED' });
    await db.query("UPDATE trips SET status='COMPLETED' WHERE id=$1", [id]);
    await service.settle();
    expect(await status(driver)).toBe('SUSPENDED');
  });

  it('counts the confirmed bookings a locked driver still has to carry', async () => {
    const driver = await person(), open = await trip(driver, 'PUBLISHED'), done = await trip(driver, 'COMPLETED');
    for (const [id, state] of [[open, 'CONFIRMED'], [open, 'CONFIRMED'], [open, 'PENDING'], [done, 'CONFIRMED']])
      await booking(id, await person(), state);
    expect(await service.obligations(driver)).toMatchObject({ driverTrips: 1, driverTripBookings: 2, passengerBookings: 0 });
  });

  it.each(['PENDING', 'CONFIRMED'])('waits for a passenger booking in %s', async (state) => {
    const passenger = await person(), id = await booking(await trip(await person(), 'PUBLISHED'), passenger, state);
    expect(await service.request(admin, { userId: passenger, reason })).toMatchObject({ state: 'PENDING' });
    await db.query("UPDATE bookings SET status='CANCELLED' WHERE id=$1", [id]);
    await service.settle();
    expect(await status(passenger)).toBe('SUSPENDED');
  });

  it('leaves both sides time to settle a finished trip, but not forever', async () => {
    const driver = await person(), passenger = await person();
    const id = await booking(await trip(driver, 'COMPLETED'), passenger, 'COMPLETED', 1);
    expect(await service.request(admin, { userId: driver, reason })).toMatchObject({ state: 'PENDING' });
    expect(await service.request(admin, { userId: passenger, reason })).toMatchObject({ state: 'PENDING' });
    await db.query('UPDATE bookings SET receipt_confirmed_at=clock_timestamp() WHERE id=$1', [id]);
    await service.settle();
    expect([await status(driver), await status(passenger)]).toEqual(['SUSPENDED', 'SUSPENDED']);
    const late = await person();
    await booking(await trip(late, 'COMPLETED'), await person(), 'COMPLETED', 25);
    expect(await service.request(admin, { userId: late, reason })).toMatchObject({ state: 'LOCKED' });
  });

  it('reopens a waiting account when the request is cancelled', async () => {
    const driver = await person(), id = await trip(driver, 'PUBLISHED');
    const lock = await service.request(admin, { userId: driver, reason });
    expect(await service.end(admin, { lockId: lock.id, reason })).toMatchObject({ state: 'CANCELLED' });
    await db.query("UPDATE trips SET status='COMPLETED' WHERE id=$1", [id]);
    await service.settle();
    expect(await status(driver)).toBe('ACTIVE');
    await db.transaction((m) => assertAccountOpen(m, driver));
  });

  it('refuses admins, unknown accounts, blank reasons and repeated or concurrent decisions', async () => {
    const user = await person();
    await expect(service.request(admin, { userId: admin, reason })).rejects.toMatchObject({ status: 400 });
    await expect(service.request(admin, { userId: randomUUID(), reason })).rejects.toMatchObject({ status: 404 });
    await expect(service.request(admin, { userId: user, reason: '        ' })).rejects.toMatchObject({ status: 400 });
    const both = await Promise.allSettled([1, 2].map(() => service.request(admin, { userId: user, reason })));
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const lockId = (await service.mine(user))!.id;
    const ends = await Promise.allSettled([1, 2].map(() => service.end(admin, { lockId, reason })));
    expect(ends.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('sees a trip published while the admin was deciding', async () => {
    const driver = await person();
    let release!: () => void, checked!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const passed = new Promise<void>((resolve) => { checked = resolve; });
    const publishing = db.transaction(async (m) => {
      await assertAccountOpen(m, driver);
      checked();
      await held;
      await m.query("INSERT INTO trips VALUES($1,$2,'PUBLISHED')", [randomUUID(), driver]);
    });
    await passed;
    const locking = service.request(admin, { userId: driver, reason });
    await new Promise((resolve) => setTimeout(resolve, 200));
    release();
    await publishing;
    expect(await locking).toMatchObject({ state: 'PENDING' });
  });

  it('denies a locked account everything except allowed operations, and hides admin operations', async () => {
    const user = await person();
    expect((await gql('{ ordinary }', user)).data.ordinary).toBe(true);
    await service.request(admin, { userId: user, reason });
    const blocked = await gql('{ ordinary }', user);
    expect(blocked.errors[0].extensions.code).toBe('ACCOUNT_LOCKED');
    expect((await gql('{ myAccountLock { state reason } }', user)).data.myAccountLock).toEqual({ state: 'LOCKED', reason });
    const other = await person();
    expect((await gql(`{ adminAccountLocks(userId: "${user}") { id } }`, other)).errors).toBeDefined();
    expect((await gql(`{ adminAccountLocks(userId: "${user}") { state requestedByName } }`, admin)).data.adminAccountLocks).toHaveLength(1);
  });
});
