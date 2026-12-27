import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AdminConductService } from './admin-conduct.service';

// Needs a disposable PostgreSQL: the suite creates its own schema and drops it afterwards.
const port = Number(process.env.ROUTESHARE_WORK_QUEUE_TEST_PORT);
(port ? describe : describe.skip)('conduct trip search', () => {
  const schema = `conduct_trips_${randomUUID().replace(/-/g, '')}`;
  const connection = { type: 'postgres' as const, host: '127.0.0.1', port, username: 'queue_test', database: 'postgres' };
  const setup = new DataSource(connection);
  const db = new DataSource({ ...connection, extra: { options: `-c search_path=${schema}` } });
  const service = new AdminConductService(db);
  const driver = randomUUID(), passenger = randomUUID(), other = randomUUID();
  const done = randomUUID(), open = randomUUID(), booking = randomUUID();

  beforeAll(async () => {
    await setup.initialize();
    await setup.query(`CREATE SCHEMA ${schema}`);
    await db.initialize();
    await db.query(`CREATE TABLE users(id uuid PRIMARY KEY,full_name text,phone text);
      CREATE TABLE trips(id uuid PRIMARY KEY,driver_id uuid,status text,departure_time timestamptz);
      CREATE TABLE trip_stops(trip_id uuid,sequence_order int,stop_name text);
      CREATE TABLE bookings(id uuid PRIMARY KEY,trip_id uuid,passenger_id uuid,booking_code text)`);
    await db.query(`INSERT INTO users VALUES($1,'Trần Văn Tài','+84900000001'),($2,'Lê Thị Khách','0900000002'),($3,'Phạm 100%',NULL)`,
      [driver, passenger, other]);
    await db.query(`INSERT INTO trips VALUES($1,$3,'COMPLETED',now()-interval '1 day'),($2,$3,'PUBLISHED',now()+interval '1 day')`, [done, open, driver]);
    await db.query(`INSERT INTO trip_stops VALUES($1,1,'Quận 1'),($1,2,'Dĩ An'),($1,3,'Biên Hòa')`, [done]);
    await db.query(`INSERT INTO bookings VALUES($1,$2,$3,'RS-DON002'),($4,$2,$5,'RS-KHAC01')`, [booking, done, passenger, randomUUID(), other]);
  });
  afterAll(async () => {
    if (db.isInitialized) await db.destroy();
    if (setup.isInitialized) { await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await setup.destroy(); }
  });

  it.each([' rs-don002 ', 'don002', 'lê thị', '0900000002', '+84 900 000 002'])('finds the booking by %s', async (term) => {
    expect(await service.findTrips(term)).toEqual([expect.objectContaining({
      tripId: done, bookingId: booking, bookingCode: 'RS-DON002', passengerName: 'Lê Thị Khách',
      driverName: 'Trần Văn Tài', origin: 'Quận 1', destination: 'Biên Hòa',
    })]);
  });

  it('lists a driver\'s trips once each, trips not yet run last', async () => {
    for (const term of ['Văn Tài', '0900.000.001'])
      expect((await service.findTrips(term)).map(({ tripId, bookingId }) => [tripId, bookingId])).toEqual([[done, null], [open, null]]);
  });

  it('treats wildcards as text and returns no phone number', async () => {
    expect(await service.findTrips('100%')).toHaveLength(1);
    expect(await service.findTrips('%%')).toEqual([]);
    expect(JSON.stringify(await service.findTrips('RS-DON002'))).not.toContain('900000');
    await expect(service.findTrips(' a ')).rejects.toThrow('từ 2 đến 100');
  });
});
