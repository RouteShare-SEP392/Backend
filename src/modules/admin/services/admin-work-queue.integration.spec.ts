import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { DriverFeesService } from '../../driver-fees/driver-fees.service';
import { WalletLedgerService } from '../../wallets/services/accounts/wallet-ledger.service';
import { AdminWorkKind } from '../dto/work-queue.dto';
import { AdminWorkQueueService } from './admin-work-queue.service';

// Needs a disposable PostgreSQL: the suite creates its own schema and drops it afterwards.
const port = Number(process.env.ROUTESHARE_WORK_QUEUE_TEST_PORT);
(port ? describe : describe.skip)('admin work queue', () => {
  const schema = `work_queue_${randomUUID().replace(/-/g, '')}`;
  const connection = { type: 'postgres' as const, host: '127.0.0.1', port, username: 'queue_test', database: 'postgres' };
  const setup = new DataSource(connection);
  const db = new DataSource({ ...connection, extra: { options: `-c search_path=${schema}` } });
  const service = new AdminWorkQueueService(db);
  const me = randomUUID(), other = randomUUID(), driver = randomUUID(), passenger = randomUUID();
  const ago = (hours: number) => new Date(Date.now() - hours * 3600000);

  const trip = async (status: string, departure: Date, arrival: Date) => {
    const id = randomUUID();
    await db.query('INSERT INTO trips VALUES($1,$2,$3,$4,$5)', [id, driver, status, departure, arrival]);
    await db.query(`INSERT INTO trip_stops VALUES($1,1,'Quận 1'),($1,2,'Dĩ An'),($1,3,'Biên Hòa')`, [id]);
    return id;
  };
  const booking = async (tripId: string, status: string, fields: Record<string, unknown> = {}) => {
    const row: Record<string, unknown> = { id: randomUUID(), trip_id: tripId, passenger_id: passenger, status,
      booking_code: `RS-${randomUUID().slice(0, 6)}`, fare_status: 'ESTIMATED', total_amount: 20000, ...fields };
    const keys = Object.keys(row);
    await db.query(`INSERT INTO bookings(${keys.join(',')}) VALUES(${keys.map((_, i) => `$${i + 1}`).join(',')})`, Object.values(row));
    return row.id as string;
  };
  const supportCase = async (tripId: string, priority: number, status: string, admin: string | null, queued: Date) => {
    const id = randomUUID();
    await db.query(`INSERT INTO support_cases VALUES($1,$2,NULL,$3,'Tài xế đến trễ',$4,$5,$6,$7)`,
      [id, passenger, tripId, priority, status, admin, queued]);
    return id;
  };
  const list = async (kind?: AdminWorkKind, actor = me) => (await service.list(actor, kind, 1)).items;

  beforeAll(async () => {
    await setup.initialize();
    await setup.query(`CREATE SCHEMA ${schema}`);
    await db.initialize();
    await db.query(`CREATE TABLE users(id uuid PRIMARY KEY,full_name text);
      CREATE TABLE driver_profiles(id uuid PRIMARY KEY,user_id uuid);
      CREATE TABLE vehicles(id uuid PRIMARY KEY,driver_profile_id uuid,plate_number text);
      CREATE TABLE driver_verifications(id uuid PRIMARY KEY,driver_profile_id uuid,type text,status text,created_at timestamptz);
      CREATE TABLE vehicle_verifications(id uuid PRIMARY KEY,vehicle_id uuid,status text,created_at timestamptz);
      CREATE TABLE trips(id uuid PRIMARY KEY,driver_id uuid,status text,departure_time timestamptz,estimated_arrival_time timestamptz);
      CREATE TABLE trip_stops(trip_id uuid,sequence_order int,stop_name text);
      CREATE TABLE bookings(id uuid PRIMARY KEY,trip_id uuid,passenger_id uuid,booking_code text,status text,fare_status text,
        total_amount numeric(14,2),no_payment_reason text,receipt_confirmed_at timestamptz,unpaid_reported_at timestamptz,completed_at timestamptz);
      CREATE TABLE support_cases(id uuid PRIMARY KEY,reporter_id uuid,booking_id uuid,trip_id uuid,issue_label text,
        priority int,status text,assigned_admin_id uuid,queued_at timestamptz);
      CREATE TABLE booking_incident_reports(id uuid PRIMARY KEY,booking_id uuid,reporter_id uuid,assigned_admin_id uuid,
        resolved_at timestamptz,created_at timestamptz);
      CREATE TABLE driver_wallets(driver_id uuid PRIMARY KEY,available_vnd bigint);
      CREATE TABLE driver_wallet_journal(driver_id uuid,operation_id text,available_delta_vnd bigint,held_delta_vnd bigint,created_at timestamptz);
      CREATE TABLE driver_wallet_topups(id uuid PRIMARY KEY,driver_id uuid,order_code bigint GENERATED ALWAYS AS IDENTITY,amount_vnd bigint,
        payment_link_id text,provider_status text,created_at timestamptz,credited_at timestamptz);
      CREATE TABLE driver_wallet_topup_transfers(provider_reference text,topup_id uuid,amount_vnd bigint,status text,recorded_at timestamptz);
      CREATE TABLE driver_wallet_withdrawals(id uuid PRIMARY KEY,driver_id uuid,reconciliation_number bigint GENERATED ALWAYS AS IDENTITY,
        amount_vnd bigint,status text,created_at timestamptz);
      CREATE TABLE driver_fee_ledger(id uuid PRIMARY KEY,driver_id uuid,note text);`);
    await db.query(`INSERT INTO users VALUES($1,'Admin Một'),($2,'Admin Hai'),($3,'Trần Tài Xế'),($4,'Lê Hành Khách')`, [me, other, driver, passenger]);
  });
  beforeEach(() => db.query(`TRUNCATE driver_profiles,vehicles,driver_verifications,vehicle_verifications,trips,trip_stops,bookings,
    support_cases,booking_incident_reports,driver_wallet_journal,driver_wallet_topups,driver_wallet_topup_transfers,driver_wallet_withdrawals`));
  afterAll(async () => {
    if (db.isInitialized) await db.destroy();
    if (setup.isInitialized) { await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await setup.destroy(); }
  });

  it('is empty when nothing is waiting', async () => {
    await expect(service.list(me, undefined, 1)).resolves.toEqual({ items: [], counts: [], total: 0, page: 1, pageSize: 20 });
  });

  it('puts priority cases first and hides cases held by another admin', async () => {
    const id = await trip('COMPLETED', ago(50), ago(49));
    const recent = await supportCase(id, 0, 'QUEUED', null, ago(1));
    const old = await supportCase(id, 0, 'QUEUED', null, ago(30));
    const priority = await supportCase(id, 1, 'QUEUED', null, ago(0.1));
    const mine = await supportCase(id, 0, 'ASSIGNED', me, ago(2));
    await supportCase(id, 1, 'ASSIGNED', other, ago(90));
    await supportCase(id, 1, 'RESOLVED', me, ago(90));
    expect((await list()).map(({ id: key, level, reason }) => [key, level, reason])).toEqual([
      [priority, 'URGENT', 'PRIORITY_CASE'], [old, 'HIGH', 'UNASSIGNED'],
      [mine, 'NORMAL', 'ASSIGNED_TO_ME'], [recent, 'NORMAL', 'UNASSIGNED'],
    ]);
  });

  it('lists open conversation reports, including enrollment reports without a booking', async () => {
    const b = await booking(await trip('COMPLETED', ago(9), ago(8)), 'CANCELLED');
    const [open, enrollment] = [randomUUID(), randomUUID()];
    await db.query(`INSERT INTO booking_incident_reports VALUES($1,$3,$4,NULL,NULL,$5),($2,NULL,$4,$6,NULL,$5),
      (gen_random_uuid(),$3,$4,$7,NULL,$5),(gen_random_uuid(),$3,$4,$6,now(),$5)`, [open, enrollment, b, passenger, ago(3), me, other]);
    expect((await list()).map((item) => item.id).sort()).toEqual([open, enrollment].sort());
  });

  it('lists late trips only when passengers wait or the trip overruns', async () => {
    const waiting = await trip('PUBLISHED', ago(0.15), ago(-1)); await booking(waiting, 'CONFIRMED');
    const empty = await trip('PUBLISHED', ago(0.15), ago(-1)); await booking(empty, 'PENDING');
    const early = await trip('PUBLISHED', ago(0.02), ago(-1)); await booking(early, 'CONFIRMED');
    const overrun = await trip('IN_PROGRESS', ago(5), ago(2));
    await trip('IN_PROGRESS', ago(2), ago(0.5));
    const items = await list(AdminWorkKind.TRIP);
    expect(items.map(({ id, level, reason, title }) => [id, level, reason, title])).toEqual([
      [waiting, 'URGENT', 'TRIP_NOT_STARTED', 'Quận 1 → Biên Hòa'],
      [overrun, 'HIGH', 'TRIP_NOT_FINISHED', 'Quận 1 → Biên Hòa'],
    ]);
    expect(items[0]).toMatchObject({ tripId: waiting, subject: 'Trần Tài Xế' });
  });

  it('lists unpaid bookings by recorded evidence', async () => {
    const id = await trip('COMPLETED', ago(60), ago(59));
    const done = { fare_status: 'FINALIZED', completed_at: ago(30) };
    const reported = await booking(id, 'COMPLETED', { ...done, completed_at: ago(1), unpaid_reported_at: ago(0.5) });
    const silent = await booking(id, 'COMPLETED', done);
    await booking(id, 'COMPLETED', { ...done, completed_at: ago(2) });
    await booking(id, 'COMPLETED', { ...done, receipt_confirmed_at: ago(29) });
    await booking(id, 'COMPLETED', { ...done, no_payment_reason: 'COVERED' });
    await booking(id, 'COMPLETED', { ...done, total_amount: 0 });
    expect((await list()).map(({ id: key, level, reason, amount }) => [key, level, reason, amount])).toEqual([
      [reported, 'HIGH', 'DRIVER_REPORTED_UNPAID', '20000.00'], [silent, 'NORMAL', 'RECEIPT_UNCONFIRMED', '20000.00'],
    ]);
  });

  it('matches wallet audit exceptions apart from withdrawals still within a day', async () => {
    const topup = randomUUID(), paid = randomUUID();
    const [stalled, fresh, lost, refunded] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await db.query(`INSERT INTO driver_wallet_topups(id,driver_id,amount_vnd,payment_link_id,created_at,credited_at)
      VALUES($1,$3,50000,NULL,$4,NULL),($2,$3,50000,'link',$4,$4)`, [topup, paid, driver, ago(5)]);
    await db.query(`INSERT INTO driver_wallet_topup_transfers VALUES('FT1',$1,40000,'RECONCILIATION',$2)`, [paid, ago(4)]);
    await db.query(`INSERT INTO driver_wallet_withdrawals(id,driver_id,amount_vnd,status,created_at) VALUES
      ($1,$5,10000,'PROCESSING',$6),($2,$5,10000,'QUEUED',$7),($3,$5,10000,'FAILED',$6),($4,$5,10000,'FAILED',$6)`,
      [stalled, fresh, lost, refunded, driver, ago(30), ago(1)]);
    await db.query(`INSERT INTO driver_wallet_journal VALUES($1,$2,10000,-10000,now())`, [driver, `withdrawal-settle:${refunded}`]);
    const items = await list(AdminWorkKind.WALLET);
    expect(Object.fromEntries(items.map(({ id, reason }) => [id, reason]))).toEqual({
      [topup]: 'CHECKOUT_UNAVAILABLE', [`${paid}:FT1`]: 'TRANSFER_MISMATCH',
      [stalled]: 'WITHDRAWAL_STALLED', [lost]: 'WITHDRAWAL_NOT_REFUNDED',
    });
    const audit: { id: string; transactionCode: string }[] = await new DriverFeesService(db, {} as ConfigService, {} as WalletLedgerService)
      .walletAudit(1, true, '');
    expect(audit.map(({ id }) => id).sort()).toEqual([...items.map(({ id }) => id), fresh].sort());
    for (const item of items) expect(audit.find(({ id }) => id === item.id)?.transactionCode).toBe(item.title);
  });

  it('counts every group while filtering and pages the list', async () => {
    const [profile, vehicle] = [randomUUID(), randomUUID()];
    await db.query('INSERT INTO driver_profiles VALUES($1,$2)', [profile, driver]);
    await db.query(`INSERT INTO vehicles VALUES($1,$2,'51A-12345')`, [vehicle, profile]);
    await db.query(`INSERT INTO driver_verifications SELECT gen_random_uuid(),$1,'IDENTITY_CARD','PENDING',now()-n*interval '1 hour' FROM generate_series(1,22) n`, [profile]);
    await db.query(`INSERT INTO vehicle_verifications VALUES(gen_random_uuid(),$1,'PENDING',$2),(gen_random_uuid(),$1,'APPROVED',$2)`, [vehicle, ago(72)]);
    const first = await service.list(me, AdminWorkKind.DRIVER_DOCUMENT, 1), second = await service.list(me, AdminWorkKind.DRIVER_DOCUMENT, 2);
    expect([first.items.length, second.items.length, first.total]).toEqual([20, 2, 22]);
    expect(new Set([...first.items, ...second.items].map(({ id }) => id)).size).toBe(22);
    expect(first.counts).toEqual([{ kind: 'DRIVER_DOCUMENT', total: 22, urgent: 0 }, { kind: 'VEHICLE_DOCUMENT', total: 1, urgent: 0 }]);
    expect((await list())[0]).toMatchObject({ kind: 'VEHICLE_DOCUMENT', level: 'NORMAL', title: '51A-12345', subject: 'Trần Tài Xế' });
    const fresh = await supportCase(await trip('COMPLETED', ago(3), ago(2)), 0, 'QUEUED', null, ago(0.1));
    expect((await list())[0].id).toBe(fresh);
    await expect(service.list(me, undefined, 0)).rejects.toThrow('Trang không hợp lệ.');
  });
});
