import { randomUUID } from 'node:crypto';
import { DataSource, EntitySchema, EntityManager } from 'typeorm';
import { BookingWriterService } from './booking-writer.service';
import { BookingCommandService } from './booking-command.service';
import { Booking } from '../entities/booking.entity';
import { BookingSegment } from '../entities/booking-segment.entity';
import { Trip } from '../../trips/entities/trip.entity';

// Keep the real transaction, passenger schedule lock and capacity queries.
// Isolate chat, recurring entitlements, moderation and unrelated preferences.
jest.mock('../../chat/services/booking-chat-lifecycle', () => ({
  openBookingChat: async () => {},
}));
jest.mock('../../conduct/conduct-gate', () => ({ assertConductAllowed: async () => {} }));
jest.mock('./repeat-passenger-rate', () => ({ readRepeatPassengerRate: async () => 0 }));
jest.mock('../../trips/services/recurring/recurring-priority-data', () => ({
  ...jest.requireActual('../../trips/services/recurring/recurring-priority-data'),
  lockRecurringTripFence: async () => {},
  readRecurringPriority: async () => new Map(),
  consumeConfirmedRecurringRights: async () => {},
}));
const url = process.env.BOOKING_TEST_DATABASE_URL;
const local =
  url &&
  ['localhost', '127.0.0.1'].includes(new URL(url).hostname) &&
  new URL(url).pathname === '/routes_check';
const schema = 'race_' + randomUUID().replaceAll('-', '');
const id = { type: 'uuid', primary: true, generated: 'uuid' } as const;
const uuid = (name: string) => ({ type: 'uuid' as const, name });
const seatsBooked = { type: Number, name: 'seats_booked' };
const tripId = uuid('trip_id');
const entities = [
  new EntitySchema({
    name: 'Trip',
    target: Trip,
    tableName: 'trips',
    columns: {
      id,
      driverId: uuid('driver_id'),
      status: { type: String },
      totalSeatsOffered: { type: Number },
      isInstantBooking: { type: Boolean },
    },
  }),
  new EntitySchema({
    name: 'Booking',
    target: Booking,
    tableName: 'bookings',
    columns: {
      id,
      tripId,
      passengerId: uuid('passenger_id'),
      clientRequestId: uuid('client_request_id'),
      status: { type: String },
      seatsBooked,
      transitionVersion: { type: Number },
      plannedPickupTime: { type: Date, name: 'planned_pickup_time' },
      plannedDropoffTime: { type: Date, name: 'planned_dropoff_time' },
      expiresAt: { type: Date, nullable: true },
      confirmedAt: { type: Date, nullable: true },
    },
  }),
  new EntitySchema({
    name: 'BookingSegment',
    target: BookingSegment,
    tableName: 'booking_segments',
    columns: {
      id,
      tripId,
      bookingId: uuid('booking_id'),
      tripLegId: uuid('trip_leg_id'),
      startFraction: { type: 'numeric', name: 'start_fraction' },
      endFraction: { type: 'numeric', name: 'end_fraction' },
      seatsBooked,
    },
  }),
];
(local ? describe : describe.skip)('local PostgreSQL last-seat contention', () => {
  let db: DataSource;
  const driver = randomUUID(),
    leg = randomUUID();
  const at = new Date(Date.now() + 3600000);
  const routes = {
    resolve: async (i: any) => ({
      pickup: { ...i.pickup, tripLegId: leg, fraction: i.pickupFraction, plannedAt: at },
      dropoff: {
        ...i.dropoff,
        tripLegId: leg,
        fraction: i.dropoffFraction,
        plannedAt: new Date(+at + 600000),
      },
      spans: [{ tripLegId: leg, startFraction: i.pickupFraction, endFraction: i.dropoffFraction }],
    }),
  };
  const notices = {
    persistForBoth: async (
      m: EntityManager,
      w: { bookingId: string; transitionVersion: number },
    ) => {
      await m.query('INSERT INTO notice_intents VALUES ($1,$2)', [
        w.bookingId,
        w.transitionVersion,
      ]);
      return [];
    },
  };
  const capacity = { rejectUnfillable: async () => [] };
  const writer = new BookingWriterService(
    routes as never,
    notices as never,
    capacity as never,
    { getAppSettings: async () => ({ repeatPassengerDiscountMaxPercent: 30 }) } as never,
  );
  beforeAll(async () => {
    db = new DataSource({
      type: 'postgres',
      url,
      entities,
      schema,
      extra: {
        options:
          '-c search_path=' + schema + ',public -c lock_timeout=5000 -c statement_timeout=8000',
      },
      uuidExtension: 'pgcrypto',
      installExtensions: false,
    });
    await db.initialize();
    await db.query('CREATE SCHEMA ' + schema);
    await db.synchronize();
    await db.query(`CREATE TABLE trip_legs(id uuid,distance_meters integer,cost_per_km numeric,route_leg_id uuid);
 CREATE TABLE trip_route_legs(id uuid,geometry geometry);
 INSERT INTO trip_legs VALUES ('${leg}',1000,1200,'${leg}');
 INSERT INTO trip_route_legs VALUES ('${leg}',ST_GeomFromText('LINESTRING(106 10,106.01 10)',4326));
 CREATE TABLE notice_intents(id uuid,version int,PRIMARY KEY(id,version));`);
  });
  afterAll(async () => {
    if (db?.isInitialized) {
      try {
        await db.query('DROP SCHEMA ' + schema + ' CASCADE');
      } finally {
        await db.destroy();
      }
    }
  });
  it.each(['instant', 'approval', 'disjoint'])(
    'serializes %s writes',
    async (mode) => {
      for (const reverse of [false, true]) {
        const trip = await db
          .getRepository(Trip)
          .save({
            driverId: driver,
            status: 'PUBLISHED',
            totalSeatsOffered: 1,
            isInstantBooking: mode !== 'approval',
          } as Trip);
        const passengers = [randomUUID(), randomUUID()];
        const create = (m: EntityManager, i: number) =>
          writer.create(
            m,
            passengers[i],
            {
              tripId: trip.id,
              clientRequestId: randomUUID(),
              acceptedPickupTime: at,
              seatsBooked: 1,
              pickupLabel: 'A',
              dropoffLabel: 'B',
              pickup: { latitude: 10, longitude: 106 },
              dropoff: { latitude: 10, longitude: 106.01 },
              pickupTripLegId: leg,
              dropoffTripLegId: leg,
              pickupFraction: mode === 'disjoint' && i === 1 ? '0.5' : '0',
              dropoffFraction: mode === 'disjoint' && i === 0 ? '0.5' : '1',
            },
            { kind: 'ORDINARY' },
          );
        const pending: string[] = [];
        if (mode === 'approval')
          for (const i of [0, 1])
            pending.push((await db.transaction((m) => create(m, i))).booking.id);
        const pids = new Set<number>();
        let unlock!: () => void;
        const barrier = new Promise<void>((resolve) => {
          unlock = resolve;
        });
        const transaction = async (work: (m: EntityManager) => Promise<unknown>) =>
          db.transaction(async (m) => {
            pids.add((await m.query('SELECT pg_backend_pid() pid'))[0].pid);
            if (pids.size === 2) unlock();
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
              await Promise.race([
                barrier,
                new Promise((_, reject) => {
                  timer = setTimeout(() => reject(Error('second connection unavailable')), 4000);
                }),
              ]);
            } finally {
              clearTimeout(timer);
            }
            return work(m);
          });
        const commands = new BookingCommandService(
          { getRepository: db.getRepository.bind(db), transaction } as never,
          writer,
          notices as never,
          { enqueueCreated: async () => {} } as never,
          capacity as never,
        );
        const results = await Promise.allSettled(
          (reverse ? [1, 0] : [0, 1]).map((i) =>
            mode === 'approval'
              ? commands.confirm(driver, pending[i])
              : transaction((m) => create(m, i)),
          ),
        );
        expect(pids.size).toBe(2);
        const failures = results
          .filter((r) => r.status === 'rejected')
          .map((r) => r.reason.message);
        expect(failures).toEqual(mode === 'disjoint' ? [] : [expect.stringContaining('ghế')]);
        const rows = await db.query(
          `SELECT s.start_fraction,s.end_fraction FROM bookings b JOIN booking_segments s ON s.booking_id=b.id JOIN notice_intents n ON n.id=b.id AND n.version=b."transitionVersion" WHERE b.trip_id=$1 AND b.status='CONFIRMED' ORDER BY s.start_fraction`,
          [trip.id],
        );
        expect(rows).toHaveLength(mode === 'disjoint' ? 2 : 1);
        if (mode === 'disjoint')
          expect(Number(rows[0].end_fraction)).toBe(Number(rows[1].start_fraction));
      }
    },
    30000,
  );
});
