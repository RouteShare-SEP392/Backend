import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AdminOverviewService } from './admin-overview.service';

// Needs a disposable PostgreSQL: the suite creates its own schema and drops it afterwards.
const port = Number(process.env.ROUTESHARE_WORK_QUEUE_TEST_PORT);
(port ? describe : describe.skip)('admin overview', () => {
  const schema = `overview_${randomUUID().replace(/-/g, '')}`;
  const connection = { type: 'postgres' as const, host: '127.0.0.1', port, username: 'queue_test', database: 'postgres' };
  const setup = new DataSource(connection);
  const db = new DataSource({ ...connection, extra: { options: `-c search_path=${schema}` } });
  const service = new AdminOverviewService(db);

  beforeAll(async () => {
    await setup.initialize();
    await setup.query(`CREATE SCHEMA ${schema}`);
    await db.initialize();
    await db.query(`CREATE TABLE users(created_at timestamptz);
      CREATE TABLE trips(driver_id int,status text,departure_time timestamptz);
      CREATE TABLE bookings(status text,requested_at timestamptz,confirmed_at timestamptz,receipt_confirmed_at timestamptz,receipt_confirmed_amount numeric(14,2));
      CREATE TABLE support_cases(status text,created_at timestamptz);
      CREATE TABLE reviews(rating int,created_at timestamptz)`);
  });
  beforeEach(() => db.query('TRUNCATE users,trips,bookings,support_cases,reviews'));
  afterAll(async () => {
    if (db.isInitialized) await db.destroy();
    if (setup.isInitialized) { await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await setup.destroy(); }
  });

  it('returns zeros for every day when there is no data', async () => {
    const result = await service.read(7);
    expect(result.daily).toHaveLength(7);
    expect(result.current).toEqual(result.previous);
    expect(result.current).toMatchObject({ trips: 0, bookings: 0, passengerPaid: 0, averageRating: null });
  });

  it('keeps future, draft and out-of-period records out', async () => {
    await db.query(`INSERT INTO trips VALUES(1,'COMPLETED',now()),(1,'COMPLETED',now()-interval '1 day'),(2,'CANCELLED',now()),
      (3,'DRAFT',now()),(4,'PUBLISHED',now()+interval '1 minute'),(5,'COMPLETED',now()-interval '7 days'),(6,'COMPLETED',now()-interval '14 days')`);
    await db.query(`INSERT INTO bookings VALUES('COMPLETED',now(),now(),now(),45000),('CANCELLED',now(),now(),NULL,NULL),
      ('PENDING',now(),NULL,NULL,NULL),('COMPLETED',now()-interval '30 days',now(),now()-interval '7 days',20000)`);
    await db.query(`INSERT INTO reviews VALUES(5,now()),(4,now())`);
    await db.query(`INSERT INTO support_cases VALUES('QUEUED',now()-interval '40 days'),('RESOLVED',now())`);
    const { current, previous, daily, openSupportCases } = await service.read(7);
    expect(current).toMatchObject({ trips: 3, completedTrips: 2, cancelledTrips: 1, activeDrivers: 1, bookings: 3,
      acceptedBookings: 2, cancelledBookings: 1, passengerPaid: 45000, supportCases: 1, reviews: 2, averageRating: 4.5 });
    expect(previous).toMatchObject({ trips: 1, completedTrips: 1, bookings: 0, passengerPaid: 20000 });
    expect(openSupportCases).toBe(1);
    expect(daily.reduce((sum, day) => sum + day.completedTrips, 0)).toBe(current.completedTrips);
    expect(daily.at(-1)).toMatchObject({ bookings: 3, passengerPaid: 45000, completedTrips: 1 });
  });

  it('compares with the previous period only up to the same moment', async () => {
    await db.query(`INSERT INTO users VALUES(now()-interval '7 days 1 minute'),(now()-interval '7 days'+interval '1 minute')`);
    const { current, previous } = await service.read(7);
    // The later one falls in neither period unless its Vietnam day is already the current period's first day.
    expect(previous.newUsers).toBe(1);
    expect(current.newUsers).toBeLessThanOrEqual(1);
  });

  it.each([0, 91, 1.5])('rejects %s days', async (days) => {
    await expect(service.read(days)).rejects.toThrow('từ 1 đến 90');
  });
});
