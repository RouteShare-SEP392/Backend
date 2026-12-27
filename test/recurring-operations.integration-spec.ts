import { AddRecurringEnrollmentAutomation1794355200000 } from '../src/core/database/migrations/1794355200000-AddRecurringEnrollmentAutomation';
import { AddRecurringNotificationSubjects1794355201000 } from '../src/core/database/migrations/1794355201000-AddRecurringNotificationSubjects';
import { AddRecurringAutomationEvidence1794355202000 } from '../src/core/database/migrations/1794355202000-AddRecurringAutomationEvidence';
import { BookingWriterService } from '../src/modules/bookings/services/booking-writer.service';
import { BookingRouteService } from '../src/modules/bookings/services/booking-route.service';
import { PendingCapacityService } from '../src/modules/bookings/services/pending-capacity.service';
import { BookingNotificationService } from '../src/modules/notifications/services/booking-notification.service';
import { RecurringEnrollmentService } from '../src/modules/bookings/services/recurring/recurring-enrollment.service';
import { EnrollmentMode, EnrollmentStatus } from '../src/modules/bookings/recurring/recurring-enrollment.types';
import { RecurringTripEnrollment } from '../src/modules/bookings/entities/recurring-trip-enrollment.entity';
import { RecurringPriorityService } from '../src/modules/trips/services/recurring/recurring-priority.service';
import { RecurringTripOccurrence } from '../src/modules/trips/entities/recurring-trip-occurrence.entity';
import { RecurringTripEnrollmentOccurrence } from '../src/modules/bookings/entities/recurring-trip-enrollment-occurrence.entity';
import { RecurringBookingService } from '../src/modules/bookings/services/recurring/recurring-booking.service';
import { RecurringWorkOutboxService } from '../src/modules/trips/services/recurring/recurring-work-outbox.service';
import { RecurringWorkOutbox } from '../src/modules/trips/entities/recurring-work-outbox.entity';
import { RecurringWorkDispatcherService } from '../src/modules/trips/services/recurring/recurring-work-dispatcher.service';
import { Queue, QueueEvents, Worker } from 'bullmq';
import { RecurringEnrollmentCancellationService } from '../src/modules/bookings/services/recurring/recurring-enrollment-cancellation.service';
import { BookingCommandService } from '../src/modules/bookings/services/booking-command.service';
import { recurringInvitationIsCurrent } from '../src/modules/notifications/services/recurring-invitation-query';
import { RecurringAutomationService } from '../src/modules/trips/services/recurring/recurring-automation.service';
import { PublicationMode, RecurringWorkKind } from '../src/modules/trips/recurring-work.types';
import { RecurringTripTemplate } from '../src/modules/trips/entities/recurring-trip-template.entity';
import { RecurringCalendarService } from '../src/modules/trips/services/recurring/recurring-calendar.service';
import { StorageService } from '../src/core/storage/storage.service';
import { RecurringEnrollmentQueryService } from '../src/modules/bookings/services/recurring/recurring-enrollment-query.service';
import { RecurringAuditService } from '../src/modules/trips/services/recurring/recurring-audit.service';
import { BookingQueryService } from '../src/modules/bookings/services/booking-query.service';

const withLocalRedis = process.env.ROUTESHARE_RECURRING_TEST_REDIS === '1' ? it : it.skip;
withLocalRedis('dispatches persisted enrollment work through local BullMQ and confirms a real booking', async () => {
  const { right, enrollmentId } = await protectedRecurringTrip();
  const work = await passengerWork(enrollmentId, right.occurrenceId);
  const connection = { host: '127.0.0.1', port: 56389, maxRetriesPerRequest: null };
  const queueName = 'recurring-test-' + randomUUID();
  const queue = new Queue(queueName, { connection });
  const events = new QueueEvents(queueName, { connection });
  const worker = new Worker<{ workId: string }>(queueName, job => recurringBookings().process(job.data.workId), { connection });
  try {
    await events.waitUntilReady();
    await worker.waitUntilReady();
    await new RecurringWorkDispatcherService(db, queue, queue).enqueue([work.id]);
    const job = await queue.getJob('recurring-' + work.id + '-1');
    expect(job?.data).toEqual({ workId: work.id });
    const result = await job.waitUntilFinished(events, 10000);
    expect(result.state).toBe('BOOKED');
    expect(await db.getRepository(Booking).findOneByOrFail({ id: result.bookingId })).toMatchObject({ status: BookingStatus.CONFIRMED });
    expect((await passengerWork(enrollmentId, right.occurrenceId)).state).toBe('DONE');
  } finally {
    await worker.close();
    await events.close();
    await queue.close();
  }
}, 25000);
import { TripLifecycleSchedulerService } from "../src/modules/trips/services/lifecycle/trip-lifecycle-scheduler.service";
import { TripChangeItineraryService } from "../src/modules/trips/services/changes/trip-change-itinerary.service";
import { TripChangeEffectsService } from "../src/modules/trips/services/changes/trip-change-effects.service";
jest.mock("@nestjs/bullmq", () => ({ InjectQueue: () => () => {} }));
import { randomUUID } from "crypto";
import { join } from "path";
import { DataSource } from "typeorm";
import { User } from "../src/modules/users/entities/user.entity";
import { DriverProfile } from "../src/modules/drivers/entities/driver-profile.entity";
import { Vehicle } from "../src/modules/vehicles/entities/vehicle.entity";
import { VerificationStatus } from "../src/common/enums/verification-status.enum";
import { VehicleType } from "../src/modules/vehicles/enums/vehicle-type.enum";
import { Trip } from "../src/modules/trips/entities/trip.entity";
import { TripLeg } from "../src/modules/trips/entities/trip-leg.entity";
import { Booking } from "../src/modules/bookings/entities/booking.entity";
import { BookingStatus } from "../src/modules/bookings/enums/booking-status.enum";
import { TripStatus } from "../src/modules/trips/enums/trip-status.enum";
import { SettingsService } from "../src/modules/settings/services/settings.service";
import { SystemSetting } from "../src/modules/settings/entities/system-setting.entity";
import { TripPublicationService } from "../src/modules/trips/services/publication/trip-publication.service";
import { TripScheduleService } from "../src/modules/trips/services/publication/trip-schedule.service";
import { TripsService } from "../src/modules/trips/services/trips.service";
import { RecurringTripsService } from "../src/modules/trips/services/recurring/recurring-trips.service";
import { TripChangeService } from "../src/modules/trips/services/changes/trip-change.service";
import { TripChangeAuditService } from "../src/modules/trips/services/changes/trip-change-audit.service";
import { NotificationDeliveryService } from "../src/modules/notifications/services/notification-delivery.service";
import { AddRecurringTripPublication1793836800000 } from "../src/core/database/migrations/1793836800000-AddRecurringTripPublication";
import { AddPublishedTripChanges1793836801000 } from "../src/core/database/migrations/1793836801000-AddPublishedTripChanges";
import { AddRecurringTemplateChanges1794268800000 } from "../src/core/database/migrations/1794268800000-AddRecurringTemplateChanges";
import { AddNotificationPushOutbox1793155200000 } from "../src/core/database/migrations/1793155200000-AddNotificationPushOutbox";
import { UserRole } from "../src/modules/users/enums/user-role.enum";
import { tripHorizon } from "../src/modules/trips/utils/trip-horizon";
import { encodePolyline } from "../src/modules/maps/utils/polyline";
import { TripSearchService } from '../src/modules/trips/services/search/trip-search.service';
import { TripRouteCandidatesService } from '../src/modules/trips/services/search/trip-route-candidates.service';
import { AddRepeatPassengerPreferences1794355203000 } from '../src/core/database/migrations/1794355203000-AddRepeatPassengerPreferences';
import { ArchiveRecurringTemplates1794441600000 } from '../src/core/database/migrations/1794441600000-ArchiveRecurringTemplates';
import { AddRecurringPendingWeekdays1794800000000 } from '../src/core/database/migrations/1794800000000-AddRecurringPendingWeekdays';
import { AddNotificationExpiry1794441601000 } from '../src/core/database/migrations/1794441601000-AddNotificationExpiry';
import { AddWeeklyRecurringNotices1794441602000 } from '../src/core/database/migrations/1794441602000-AddWeeklyRecurringNotices';
import { CreateBookingChat1794902400000 } from '../src/core/database/migrations/1794902400000-CreateBookingChat';
import { CreateBookingIncidentReports1794902401000 } from '../src/core/database/migrations/1794902401000-CreateBookingIncidentReports';
import { AddEnrollmentChatSubject1794902403000 } from '../src/core/database/migrations/1794902403000-AddEnrollmentChatSubject';
import { CreateConductDecisions1795161609000 } from '../src/core/database/migrations/1795161609000-CreateConductDecisions';
import { CreateAdminSettingChanges1795161611000 } from '../src/core/database/migrations/1795161611000-CreateAdminSettingChanges';
import { CreateDriverFeeWallet1795161614000 } from '../src/core/database/migrations/1795161614000-CreateDriverFeeWallet';
import { AddWalletPublicationActivation1795161617000 } from '../src/core/database/migrations/1795161617000-AddWalletPublicationActivation';

// Deliberately isolated fixture: never reads .env or connects to an application database.
const schema = "recurring_test_" + randomUUID().replace(/-/g, "");
const bootstrap = new DataSource({
  type: "postgres",
  host: "127.0.0.1",
  port: 55439,
  username: "postgres",
  password: "routeshare-local-test",
  database: "routeshare_test",
});
const db = new DataSource({
  schema,
  type: "postgres",
  host: "127.0.0.1",
  port: 55439,
  username: "postgres",
  password: "routeshare-local-test",
  database: "routeshare_test",
  entities: [join(process.cwd(), "src/**/*.entity.ts").replace(/\\/g, "/")],
  synchronize: true,
  logging: process.env.ROUTESHARE_LOCAL_SQL_ERRORS === '1' ? ['error'] : false,
  extra: {
    max: 6,
    options: `-c statement_timeout=15000 -c search_path=${schema},public`,
  },
});
let delivery: NotificationDeliveryService;
let driver: User,
  passenger: User,
  vehicle: Vehicle,
  publication: TripPublicationService,
  trips: TripsService,
  recurring: RecurringTripsService,
  changes: TripChangeService;
const point = (n: number) => ({
  stopName: `Điểm ${n}`,
  stopAddress: `Đường ${n}`,
  latitude: 10.8 + n * 0.01,
  longitude: 106.8 + n * 0.01,
});
const departure = () => new Date(tripHorizon().start + 86400000 + 8 * 3600000);
const input = () => ({
  vehicleId: vehicle.id,
  departureTime: departure(),
  totalSeatsOffered: 3,
  isInstantBooking: false,
  origin: point(0),
  destination: point(1),
  costPerKm: 1200,
});
async function booking(trip: Trip, status = BookingStatus.CONFIRMED) {
  const leg = await db
    .getRepository(TripLeg)
    .findOneByOrFail({ tripId: trip.id, sequenceOrder: 0 });
  return db.getRepository(Booking).save({
    clientRequestId: randomUUID(),
    requestFingerprint: "0".repeat(64),
    bookingCode: randomUUID(),
    tripId: trip.id,
    passengerId: passenger.id,
    pickupTripLegId: leg.id,
    dropoffTripLegId: leg.id,
    pickupFraction: "0",
    dropoffFraction: "1",
    pickupLocation: { type: "Point", coordinates: [106.8, 10.8] },
    dropoffLocation: { type: "Point", coordinates: [106.81, 10.81] },
    pickupLabel: "A",
    dropoffLabel: "B",
    plannedPickupTime: trip.departureTime,
    originalAcceptedPickupTime: trip.departureTime,
    plannedDropoffTime: trip.estimatedArrivalTime,
    seatsBooked: 1,
    status,
    expiresAt: status === BookingStatus.PENDING ? trip.departureTime : null,
  });
}
async function clean() {
  await db.query(
    "TRUNCATE booking_segments,recurring_trip_template_changes,trip_changes,recurring_trip_attempts,recurring_trip_occurrences,recurring_trip_batches,recurring_trip_templates,notifications,bookings,trips CASCADE",
  );
}
beforeAll(async () => {
  await bootstrap.initialize();
  await bootstrap.query('CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public');
  await bootstrap.query(`CREATE SCHEMA "${schema}"`);
  await db.initialize();
  await db.query(`SET search_path TO "${schema}", public`);
  // Publication reads this migration-only table before the recurring notification
  // migrations provide the columns required by the full account-lock migration.
  await db.query(`CREATE TABLE account_locks (
    user_id uuid NOT NULL REFERENCES users(id),
    state varchar(16) NOT NULL CHECK (state IN ('PENDING','LOCKED','CANCELLED','UNLOCKED'))
  )`);
  driver = await db.getRepository(User).save({
    phone: "0900000091",
    passwordHash: "test-only",
    fullName: "Tài xế local",
  });
  passenger = await db.getRepository(User).save({
    phone: "0900000092",
    passwordHash: "test-only",
    fullName: "Khách local",
  });
  const profile = await db.getRepository(DriverProfile).save({
    userId: driver.id,
    verificationStatus: VerificationStatus.APPROVED,
  });
  vehicle = await db.getRepository(Vehicle).save({
    driverProfileId: profile.id,
    vehicleType: VehicleType.CAR_4_SEATS,
    seatCapacity: 4,
    isActive: true,
    verificationStatus: VerificationStatus.APPROVED,
    make: "Test",
    model: "Local",
    color: "Trắng",
    plateNumber: "TEST-091",
  });
  const policy = new SettingsService(db.getRepository(SystemSetting), db),
    schedule = new TripScheduleService();
  publication = new TripPublicationService(
    {
      findVehicleById: (id: string) =>
        db
          .getRepository(Vehicle)
          .findOne({ where: { id }, relations: ["driverProfile"] }),
    } as never,
    {
      computeTripRoute: async (origin, destination, waypoints = []) => {
        const points = [origin, ...waypoints, destination];
        return {
          distanceMeters: (points.length - 1) * 1000,
          distanceKm: points.length - 1,
          durationSeconds: (points.length - 1) * 600,
          durationMinutes: (points.length - 1) * 10,
          points,
          polyline: encodePolyline(points),
          legs: points.slice(1).map((p, i) => ({
            sequenceOrder: i,
            distanceMeters: 1000,
            durationSeconds: 600,
            polyline: encodePolyline([points[i], p]),
            points: [points[i], p],
          })),
        };
      },
    } as never,
    policy,
    {} as never,
    {} as never,
    schedule,
  );
  trips = new TripsService(db, publication, schedule);
  const policyRunner = db.createQueryRunner();
  try {
    await new CreateConductDecisions1795161609000().up(policyRunner);
    await new CreateAdminSettingChanges1795161611000().up(policyRunner);
    await new CreateDriverFeeWallet1795161614000().up(policyRunner);
    await new AddWalletPublicationActivation1795161617000().up(policyRunner);
  } finally {
    await policyRunner.release();
  }
  const original = await trips.createTrip(driver.id, input()),
    oldBooking = await booking(original);
  await db.query(
    "DROP TABLE recurring_work_outbox,recurring_trip_enrollment_changes,recurring_trip_enrollment_occurrences,recurring_trip_enrollment_exceptions,recurring_trip_enrollments,recurring_trip_template_changes,trip_changes,recurring_trip_occurrences,recurring_trip_batches,recurring_trip_templates",
  );
  await db.query(
    "ALTER TABLE trips DROP COLUMN revision,DROP COLUMN original_departure_time,DROP COLUMN replacement_trip_id; ALTER TABLE bookings DROP COLUMN original_accepted_pickup_time",
  );
  const runner = db.createQueryRunner();
  await runner.connect();
  const recurringMigration = new AddRecurringTripPublication1793836800000(),
    changeMigration = new AddPublishedTripChanges1793836801000();
  await runner.startTransaction();
  await recurringMigration.up(runner);
  await changeMigration.up(runner);
  await runner.commitTransaction();
  expect(
    (await db.getRepository(Trip).findOneByOrFail({ id: original.id }))
      .originalDepartureTime,
  ).toEqual(original.departureTime);
  expect(
    (await db.getRepository(Booking).findOneByOrFail({ id: oldBooking.id }))
      .originalAcceptedPickupTime,
  ).toEqual(oldBooking.plannedPickupTime);
  await changeMigration.down(runner);
  await recurringMigration.down(runner);
  await recurringMigration.up(runner);
  await changeMigration.up(runner);
  const templateMigration = new AddRecurringTemplateChanges1794268800000();
  await templateMigration.up(runner);
  await templateMigration.down(runner);
  await templateMigration.up(runner);
  await db.query(
    `CREATE TABLE notifications(id uuid PRIMARY KEY,event_id uuid NOT NULL,recipient_id uuid NOT NULL REFERENCES users(id),notification_type text NOT NULL,booking_id uuid,trip_id uuid,aggregate_version int,title text,body text,CONSTRAINT notifications_subject_check CHECK(num_nonnulls(booking_id,trip_id)=1),UNIQUE(event_id,recipient_id,notification_type));CREATE TABLE booking_stop_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid NOT NULL REFERENCES bookings(id),event_type text NOT NULL,occurred_at timestamptz DEFAULT clock_timestamp());`,
  );
  await new AddNotificationPushOutbox1793155200000().up(runner);
  await new AddRecurringEnrollmentAutomation1794355200000().up(runner);
  await new AddRecurringNotificationSubjects1794355201000().up(runner);
  await new AddRecurringAutomationEvidence1794355202000().up(runner);
  await runner.query('DROP TABLE IF EXISTS driver_passenger_preferences');
  await new AddRepeatPassengerPreferences1794355203000().up(runner);
  await new ArchiveRecurringTemplates1794441600000().up(runner);
  await new AddNotificationExpiry1794441601000().up(runner);
  await new AddWeeklyRecurringNotices1794441602000().up(runner);
  await new AddRecurringPendingWeekdays1794800000000().up(runner);
  await new CreateBookingChat1794902400000().up(runner);
  await new CreateBookingIncidentReports1794902401000().up(runner);
  await new AddEnrollmentChatSubject1794902403000().up(runner);
  await db.query('ALTER TABLE notifications ADD COLUMN read_at timestamptz');
  await runner.release();
  delivery = new NotificationDeliveryService({
    enqueueCreated: async () => {},
  } as never);
  const lifecycle = new TripLifecycleSchedulerService(db);
  recurring = new RecurringTripsService(db, publication, schedule, lifecycle, delivery);
  changes = new TripChangeService(
    db,
    schedule,
    publication,
    new TripChangeItineraryService(db, policy, trips),
    trips,
    delivery,
    new TripChangeEffectsService(delivery, {
      evalStrict: async () => 1,
    } as never),
    lifecycle,
  );
  await clean();
}, 30000);
afterAll(async () => {
  if (db.isInitialized) await db.destroy();
  if (bootstrap.isInitialized) {
    if (!/^recurring_test_[a-f0-9]+$/.test(schema))
      throw new Error("Unexpected test schema");
    await bootstrap.query(`DROP SCHEMA "${schema}" CASCADE`);
    await bootstrap.destroy();
  }
});
afterEach(async () => {
  jest.restoreAllMocks();
  if (db.isInitialized) await clean();
});
async function batch() {
  const template = await recurring.save(driver.id, {
    clientRequestId: randomUUID(),
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    trip: input(),
  });
  const preview = await recurring.previewRecurringBatch(driver.id, template.id);
  return {
    templateId: template.id,
    expectedVersion: template.version,
    clientRequestId: randomUUID(),
    dates: preview.dates
      .filter((d) => d.state === "ELIGIBLE")
      .slice(0, 2)
      .map((d) => d.localDate),
  };
}
it('applies the depleted wallet gate to both publication paths only in mode 1', async () => {
  const request = await batch();
  await db.query('UPDATE driver_fee_policy SET publish_mode=1,effective_at=clock_timestamp()');
  try {
    await expect(trips.createTrip(driver.id, input())).rejects.toThrow('Số dư phí nền tảng đã hết');
    await expect(recurring.publishRecurringBatch(driver.id, request)).resolves.toMatchObject({
      state: 'BLOCKED',
      outcomes: expect.arrayContaining([expect.objectContaining({
        state: 'BLOCKED', reason: expect.stringContaining('Số dư phí nền tảng đã hết'),
      })]),
    });
    expect(await db.getRepository(Trip).count()).toBe(0);
    await db.query('UPDATE driver_fee_policy SET publish_mode=0');
    await expect(recurring.publishRecurringBatch(driver.id, {...request, clientRequestId: randomUUID()})).resolves.toMatchObject({state:'PUBLISHED'});
  } finally {
    await db.query('UPDATE driver_fee_policy SET publish_mode=0,effective_at=NULL');
  }
});

it('snapshots the changed platform fee only on newly published single and recurring trips', async () => {
  const settings = new SettingsService(db.getRepository(SystemSetting), db);
  const before = await settings.getAppSettings();
  const existing = await trips.createTrip(driver.id, input());
  const admin = await db.getRepository(User).save({
    phone: '0900000078', passwordHash: 'test-only', fullName: 'Admin phí local', role: UserRole.ADMIN,
  });
  try {
    await settings.updateSettings(admin.id, { platformFeePercent: 12.25 });
    const next = await trips.createTrip(driver.id, {
      ...input(), departureTime: new Date(departure().getTime() + 4 * 3600000),
    });
    const request = await batch();
    const published = await recurring.publishRecurringBatch(driver.id, request);
    expect(published.state).toBe('PUBLISHED');
    expect(published.tripIds.length).toBeGreaterThan(0);

    const repo = db.getRepository(Trip);
    expect((await repo.findOneByOrFail({ id: existing.id })).platformFeePercentSnapshot)
      .toBe(before.platformFeePercent.toFixed(2));
    for (const id of [next.id, ...published.tripIds]) {
      expect((await repo.findOneByOrFail({ id })).platformFeePercentSnapshot).toBe('12.25');
    }
  } finally {
    await settings.updateSettings(admin.id, { platformFeePercent: before.platformFeePercent });
    await db.getRepository(User).delete(admin.id);
  }
});
it("upgrades and round-trips the two additive migrations without losing baseline trip/booking times", async () => {
  expect(
    (
      await db.query(
        "SELECT count(*)::int n FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='trips' AND column_name IN ('revision','original_departure_time','replacement_trip_id')",
      )
    )[0].n,
  ).toBe(3);
});
it("serializes concurrent duplicate batch confirmations and replays the same trip IDs", async () => {
  const request = await batch();
  const [a, b] = await Promise.all([
    recurring.publishRecurringBatch(driver.id, request),
    recurring.publishRecurringBatch(driver.id, request),
  ]);
  expect(a.tripIds).toEqual(b.tripIds);
  expect(a.tripIds).toHaveLength(2);
  expect(await db.getRepository(Trip).count()).toBe(2);
});
it("serializes identical template saves and atomically rolls back a template edit when evidence persistence fails", async () => {
  const request = {
    clientRequestId: randomUUID(),
    weekdays: [1, 3],
    trip: input(),
  };
  const [a, b] = await Promise.all([
    recurring.save(driver.id, request),
    recurring.save(driver.id, request),
  ]);
  expect(a).toEqual(b);
  expect(
    (await db.query("SELECT count(*)::int n FROM recurring_trip_templates"))[0]
      .n,
  ).toBe(1);
  expect(
    (
      await db.query(
        "SELECT count(*)::int n FROM recurring_trip_template_changes",
      )
    )[0].n,
  ).toBe(1);
  await db.query(`CREATE FUNCTION fail_template_evidence() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test evidence failure'; END $$;
    CREATE TRIGGER fail_template_evidence BEFORE INSERT ON recurring_trip_template_changes FOR EACH ROW EXECUTE FUNCTION fail_template_evidence()`);
  try {
    await expect(
      recurring.save(
        driver.id,
        { ...request, clientRequestId: randomUUID(), weekdays: [2, 4] },
        a.id,
        1,
      ),
    ).rejects.toThrow();
    const [saved] = await db.query(
      "SELECT version,weekdays FROM recurring_trip_templates WHERE id=$1",
      [a.id],
    );
    expect(saved).toMatchObject({ version: 1, weekdays: [1, 3] });
  } finally {
    await db.query(
      "DROP TRIGGER fail_template_evidence ON recurring_trip_template_changes; DROP FUNCTION fail_template_evidence()",
    );
  }
});
it("serializes batches against overlapping one-off publication without partial batches", async () => {
  const request = await batch();
  const result = await Promise.allSettled([
    recurring.publishRecurringBatch(driver.id, request),
    trips.createTrip(driver.id, input()),
  ]);
  const row = result[0];
  if (row.status === "fulfilled" && row.value.state === "PUBLISHED") {
    expect(row.value.tripIds).toHaveLength(2);
    expect(result[1].status).toBe("rejected");
    expect(await db.getRepository(Trip).count()).toBe(2);
  } else {
    expect(result[1].status).toBe("fulfilled");
    expect(await db.getRepository(Trip).count()).toBe(1);
  }
});
it("rolls back every date when persistence fails on the second generated trip", async () => {
  const request = await batch(),
    write = publication.write.bind(publication);
  let n = 0;
  jest.spyOn(publication, "write").mockImplementation(async (...args) => {
    if (++n === 2) throw new Error("injected write failure");
    return write(...args);
  });
  await expect(
    recurring.publishRecurringBatch(driver.id, request),
  ).rejects.toThrow();
  expect(await db.getRepository(Trip).count()).toBe(0);
  expect(
    (
      await db.query("SELECT count(*)::int n FROM recurring_trip_occurrences")
    )[0].n,
  ).toBe(0);
  expect(
    (await db.query("SELECT state FROM recurring_trip_attempts"))[0].state,
  ).toBe("FAILED");
});
it("retimes appointments and persists real inbox/outbox atomically while preserving booking baselines", async () => {
  const trip = await trips.createTrip(driver.id, input()),
    b = await booking(trip);
  const request = {
    tripId: trip.id,
    expectedRevision: 1,
    departureTime: new Date(trip.departureTime.getTime() + 20 * 60000),
  };
  const preview = await changes.previewTripChange(driver.id, request);
  await changes.changeTrip(driver.id, {
    ...request,
    clientRequestId: randomUUID(),
    previewFingerprint: preview.previewFingerprint,
  });
  const saved = await db.getRepository(Booking).findOneByOrFail({ id: b.id });
  expect(
    saved.plannedPickupTime.getTime() - b.plannedPickupTime.getTime(),
  ).toBe(20 * 60000);
  expect(saved.originalAcceptedPickupTime).toEqual(b.plannedPickupTime);
  expect(
    (await db.query("SELECT count(*)::int n FROM notifications"))[0].n,
  ).toBe(2);
  expect(
    (await db.query("SELECT count(*)::int n FROM notification_push_outbox"))[0]
      .n,
  ).toBe(2);
  const audit = await new TripChangeAuditService(db).changes(
    UserRole.ADMIN,
    {},
  );
  expect(audit.items[0].inboxCount).toBe(2);
  expect(audit.items[0].currentDepartureTime).toBeInstanceOf(Date);
});
it("replacement either rolls back completely or cancels old bookings and links the new trip", async () => {
  const trip = await trips.createTrip(driver.id, input()),
    b = await booking(trip);
  const request = {
    tripId: trip.id,
    expectedRevision: 1,
    departureTime: new Date(trip.departureTime.getTime() + 31 * 60000),
  };
  const preview = await changes.previewTripChange(driver.id, request),
    command = {
      ...request,
      clientRequestId: randomUUID(),
      previewFingerprint: preview.previewFingerprint,
      confirmReplacement: true,
    };
  const spy = jest
    .spyOn(publication, "write")
    .mockRejectedValueOnce(new Error("injected replacement failure"));
  await expect(changes.changeTrip(driver.id, command)).rejects.toThrow();
  expect(
    (await db.getRepository(Trip).findOneByOrFail({ id: trip.id })).status,
  ).toBe(TripStatus.PUBLISHED);
  expect(
    (await db.getRepository(Booking).findOneByOrFail({ id: b.id })).status,
  ).toBe(BookingStatus.CONFIRMED);
  expect(
    (await db.query("SELECT count(*)::int n FROM notifications"))[0].n,
  ).toBe(0);
  spy.mockRestore();
  const result = await changes.changeTrip(driver.id, command);
  expect(result.replacementTripId).toBeTruthy();
  expect(
    (await db.getRepository(Booking).findOneByOrFail({ id: b.id }))
      .cancellationReasonCode,
  ).toBe("DRIVER_SCHEDULE_CHANGED");
  expect((await changes.changeTrip(driver.id, command)).operationId).toBe(
    result.operationId,
  );
});
it("cannot both commit BOARD and ordinary cancellation during a race", async () => {
  const trip = await trips.createTrip(driver.id, input()),
    b = await booking(trip);
  await db
    .getRepository(Trip)
    .update(trip.id, { status: TripStatus.IN_PROGRESS });
  const result = await Promise.allSettled([
    db.transaction(async (m) => {
      const locked = await m.findOneOrFail(Trip, {
        where: { id: trip.id },
        lock: { mode: "pessimistic_write" },
      });
      if (locked.status !== TripStatus.IN_PROGRESS)
        throw new Error("boarding no longer eligible");
      await m.query(
        "INSERT INTO booking_stop_events(booking_id,event_type) VALUES($1,'BOARD')",
        [b.id],
      );
    }),
    changes.cancelTrip(driver.id, {
      tripId: trip.id,
      expectedRevision: 1,
      clientRequestId: randomUUID(),
      explanation: "Kiểm tra local",
    }),
  ]);
  expect(result.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const saved = await db.getRepository(Trip).findOneByOrFail({ id: trip.id }),
    events = await db.query(
      "SELECT id FROM booking_stop_events WHERE booking_id=$1",
      [b.id],
    );
  expect(
    saved.status === TripStatus.CANCELLED
      ? events.length === 0
      : events.length === 1,
  ).toBe(true);
});

it("replaces an edited route and leaves pending/confirmed passengers to request afresh", async () => {
  const trip = await trips.createTrip(driver.id, input()),
    confirmed = await booking(trip),
    pending = await booking(trip, BookingStatus.PENDING);
  const request = {
    tripId: trip.id,
    expectedRevision: 1,
    departureTime: trip.departureTime,
    route: { ...input(), destination: point(2) },
  };
  const preview = await changes.previewTripChange(driver.id, request);
  expect(preview.reasonCode).toBe("DRIVER_ROUTE_CHANGED");
  const result = await changes.changeTrip(driver.id, {
    ...request,
    clientRequestId: randomUUID(),
    previewFingerprint: preview.previewFingerprint,
    confirmReplacement: true,
  });
  expect(
    (await db.getRepository(Booking).findOneByOrFail({ id: confirmed.id }))
      .cancellationReasonCode,
  ).toBe("DRIVER_ROUTE_CHANGED");
  expect(
    (await db.getRepository(Booking).findOneByOrFail({ id: pending.id }))
      .status,
  ).toBe(BookingStatus.CANCELLED);
  expect(
    await db
      .getRepository(Booking)
      .countBy({ tripId: result.replacementTripId }),
  ).toBe(0);
});
it("rolls back trip and booking cancellation when transactional notification persistence fails", async () => {
  const trip = await trips.createTrip(driver.id, input()),
    b = await booking(trip);
  jest
    .spyOn(delivery, "persist")
    .mockRejectedValueOnce(new Error("injected inbox failure"));
  await expect(
    changes.cancelTrip(driver.id, {
      tripId: trip.id,
      expectedRevision: 1,
      clientRequestId: randomUUID(),
      explanation: "Kiểm tra rollback",
    }),
  ).rejects.toThrow();
  expect(
    (await db.getRepository(Trip).findOneByOrFail({ id: trip.id })).status,
  ).toBe(TripStatus.PUBLISHED);
  expect(
    (await db.getRepository(Booking).findOneByOrFail({ id: b.id })).status,
  ).toBe(BookingStatus.CONFIRMED);
  expect(
    (await db.query("SELECT count(*)::int n FROM notification_push_outbox"))[0]
      .n,
  ).toBe(0);
});

function bookingWriter() {
  const settings = new SettingsService(db.getRepository(SystemSetting), db);
  return new BookingWriterService(new BookingRouteService(settings),new BookingNotificationService(delivery),new PendingCapacityService(),settings);
}

function searchTrips() {
  return new TripSearchService(db, new SettingsService(db.getRepository(SystemSetting), db),
    new TripRouteCandidatesService(db));
}

function tripSearchInput(trip: Trip, reverse = false) {
  const coordinates = (n: number) => ({ latitude: point(n).latitude, longitude: point(n).longitude });
  return { origin: coordinates(reverse ? 1 : 0), destination: coordinates(reverse ? 0 : 1),
    departureTime: trip.departureTime, seatsNeeded: 1 };
}

it('search acceptance: driver publishes, passenger finds and books, only eligible trips remain', async () => {
  const trip = await trips.createTrip(driver.id, input());
  const search = searchTrips(), criteria = tripSearchInput(trip);
  expect(await search.search(criteria, driver.id)).toEqual([]);
  expect(await search.search(tripSearchInput(trip, true), passenger.id)).toEqual([]);
  const [match] = await search.search(criteria, passenger.id);
  expect(match.trip.id).toBe(trip.id);
  const request = { ...await writerInput(trip), pickupTripLegId: match.pickupTripLegId,
    dropoffTripLegId: match.dropoffTripLegId, pickupFraction: match.pickupFraction,
    dropoffFraction: match.dropoffFraction, acceptedPickupTime: match.plannedPickupTime };
  const commands = new BookingCommandService(db, bookingWriter(), new BookingNotificationService(delivery), delivery);
  const saved = await commands.create(passenger.id, request);
  expect(saved.status).toBe(BookingStatus.PENDING);
  expect(await search.search(criteria, passenger.id)).toEqual([]);
  await expect(commands.confirm(passenger.id, saved.id)).rejects.toThrow('Chỉ tài xế của chuyến');
  expect((await commands.confirm(driver.id, saved.id)).status).toBe(BookingStatus.CONFIRMED);
  expect(await search.search(criteria, passenger.id)).toEqual([]);
});

it('search acceptance: persisted search policy changes results without editing a published trip', async () => {
  const trip = await trips.createTrip(driver.id, input());
  const admin = await db.getRepository(User).save({
    phone: '0900000093', passwordHash: 'test-only', fullName: 'Admin local', role: UserRole.ADMIN,
  });
  const settings = new SettingsService(db.getRepository(SystemSetting), db);
  const original = await settings.getAppSettings();
  const search = searchTrips();
  const base = tripSearchInput(trip);
  const offset = {
    ...base,
    origin: { ...base.origin, latitude: base.origin.latitude + 0.01, longitude: base.origin.longitude - 0.01 },
  };
  const later = { ...base, departureTime: new Date(trip.departureTime.getTime() + 30 * 60000) };

  try {
    expect(await search.search(offset, passenger.id)).toEqual([expect.objectContaining({ isBestMatch: true })]);
    expect(await search.search(later, passenger.id)).toHaveLength(1);
    await settings.updateSettings(admin.id, { defaultSearchTimeWindowMinutes: 15, bestMatchRadiusMeters: 500 });
    expect(await search.search(later, passenger.id)).toEqual([]);
    expect(await search.search(offset, passenger.id)).toEqual([expect.objectContaining({ isBestMatch: false })]);
    await settings.updateSettings(admin.id, { defaultSearchRadiusMeters: 500 });
    expect(await search.search(offset, passenger.id)).toEqual([]);
    expect((await search.search(base, passenger.id))[0].trip.departureTime).toEqual(trip.departureTime);
  } finally {
    const { defaultSearchTimeWindowMinutes, defaultSearchRadiusMeters, bestMatchRadiusMeters } = original;
    await settings.updateSettings(admin.id, { defaultSearchTimeWindowMinutes, defaultSearchRadiusMeters, bestMatchRadiusMeters });
    await db.getRepository(User).delete(admin.id);
  }
});
async function writerInput(t: Trip) {
  const leg = await db.getRepository(TripLeg).findOneByOrFail({tripId:t.id,sequenceOrder:0});
  return {clientRequestId:randomUUID(),tripId:t.id,pickup:point(0),dropoff:point(1),pickupLabel:'A',dropoffLabel:'B',
    pickupTripLegId:leg.id,dropoffTripLegId:leg.id,pickupFraction:'0',dropoffFraction:'1',seatsBooked:2,acceptedPickupTime:t.departureTime};
}
it.each([false,true])('writes ordinary booking, segments and both inboxes in the caller transaction (instant=%s)', async (isInstantBooking) => {
  const t = await trips.createTrip(driver.id,{...input(),isInstantBooking});
  const request = await writerInput(t);
  const result = await db.transaction(m => bookingWriter().create(m,passenger.id,request,{kind:'ORDINARY'}));
  expect(result.booking.status).toBe(isInstantBooking ? BookingStatus.CONFIRMED : BookingStatus.PENDING);
  expect(result.booking.originalAcceptedPickupTime).toEqual(t.departureTime);
  expect((await db.query('SELECT seats_booked FROM booking_segments WHERE booking_id=$1',[result.booking.id]))[0].seats_booked).toBe(2);
  expect((await db.query('SELECT count(*)::int AS n FROM notifications WHERE booking_id=$1',[result.booking.id]))[0].n).toBe(2);
  const replay = await db.transaction(m => bookingWriter().create(m,passenger.id,request,{kind:'ORDINARY'}));
  expect(replay.booking.id).toBe(result.booking.id);
  expect(replay.notices).toEqual([]);
});
it('rolls back booking, route segments, stakeholder inboxes and push intents with its caller', async () => {
  const t = await trips.createTrip(driver.id,input());
  const request = await writerInput(t);
  await expect(db.transaction(async m => {
    await bookingWriter().create(m,passenger.id,request,{kind:'ORDINARY'});
    throw new Error('caller rollback');
  })).rejects.toThrow('caller rollback');
  for (const table of ['bookings','booking_segments','notifications','notification_push_outbox'])
    expect((await db.query(`SELECT count(*)::int AS n FROM ${table}`))[0].n).toBe(0);
  expect(await db.getRepository(Trip).count()).toBe(1);
});

function enrollments() { return new RecurringEnrollmentService(db,new SettingsService(db.getRepository(SystemSetting),db),delivery); }
async function enrollmentTemplate() {
  const request=await batch();
  await recurring.publishRecurringBatch(driver.id,request);
  return request.templateId;
}
function enrollmentInput(templateId: string) {
  return {templateId,clientRequestId:randomUUID(),expectedVersion:1,mode:EnrollmentMode.AUTO_BOOK,scope:{
    weekdays:[0,1,2,3,4,5,6],seatsBooked:2,pickup:point(0),dropoff:point(1),pickupLabel:'A',dropoffLabel:'B',
    pickupWindowStart:'00:00',pickupWindowEnd:'23:59',maxCostPerKm:'1500',
  }};
}
it('keeps recurring approval separate, owner-authorized and retry-safe', async () => {
  const templateId=await enrollmentTemplate(), request=enrollmentInput(templateId), service=enrollments();
  const first=await service.request(passenger.id,request);
  expect(first.status).toBe(EnrollmentStatus.PENDING_APPROVAL);
  expect((await service.request(passenger.id,request)).id).toBe(first.id);
  await expect(service.approve(passenger.id,{enrollmentId:first.id,clientRequestId:randomUUID(),expectedVersion:first.version})).rejects.toThrow();
  const approved=await service.approve(driver.id,{enrollmentId:first.id,clientRequestId:randomUUID(),expectedVersion:first.version});
  expect(approved.status).toBe(EnrollmentStatus.APPROVED);
  expect(await db.getRepository(Booking).count()).toBe(0);
});
it('serializes overlapping driver approvals and refuses reductions below approved demand', async () => {
  const templateId=await enrollmentTemplate(), service=enrollments();
  const other=await db.getRepository(User).save({fullName:'Khách khác',phone:'09'+randomUUID().replace(/\D/g,'').padEnd(8,'1').slice(0,8),passwordHash:'test-only'});
  const first=await service.request(passenger.id,enrollmentInput(templateId));
  const second=await service.request(other.id,enrollmentInput(templateId));
  const results=await Promise.allSettled([first,second].map(row=>service.approve(driver.id,{enrollmentId:row.id,clientRequestId:randomUUID(),expectedVersion:row.version})));
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect(await db.getRepository(RecurringTripEnrollment).countBy({templateId,status:EnrollmentStatus.APPROVED})).toBe(1);
  const draft=await recurring.draft(driver.id,templateId);
  await expect(recurring.save(driver.id,{clientRequestId:randomUUID(),weekdays:draft.template.weekdays,trip:{...draft.trip,totalSeatsOffered:1}},templateId,draft.template.version)).rejects.toThrow();
});

it('initializes expiring priority on actual new occurrences before public booking can claim it', async () => {
  const templateId=await enrollmentTemplate(),service=enrollments();
  const requested=await service.request(passenger.id,enrollmentInput(templateId));
  await service.approve(driver.id,{enrollmentId:requested.id,clientRequestId:randomUUID(),expectedVersion:requested.version});
  const preview=await recurring.previewRecurringBatch(driver.id,templateId);
  const result=await recurring.publishRecurringBatch(driver.id,{templateId,clientRequestId:randomUUID(),expectedVersion:preview.template.version,dates:preview.dates.filter(d=>d.state==='ELIGIBLE').slice(0,1).map(d=>d.localDate)});
  const t=await db.getRepository(Trip).findOneByOrFail({id:result.tripIds[0]});
  const occurrence=await db.getRepository(RecurringTripOccurrence).findOneByOrFail({currentTripId:t.id});
  const priority=new RecurringPriorityService();
  const policy=await new SettingsService(db.getRepository(SystemSetting),db).getAppSettings();
  await db.transaction(m=>priority.initialize(m,t,occurrence.id,new Date(),policy));
  const rights=await priority.readForTrips(db.manager,[t.id]);
  expect(rights.get(t.id).rights).toHaveLength(1);
  expect(await db.getRepository(Booking).count()).toBe(0);
  const outsider=await db.getRepository(User).save({fullName:'Khách lẻ',phone:'08'+randomUUID().replace(/\D/g,'').padEnd(8,'2').slice(0,8),passwordHash:'test-only'});
  const inputForOutsider=await writerInput(t);
  await expect(db.transaction(m=>bookingWriter().create(m,outsider.id,inputForOutsider,{kind:'ORDINARY'}))).rejects.toThrow();
  const right=await db.getRepository(RecurringTripEnrollmentOccurrence).findOneByOrFail({enrollmentId:requested.id,occurrenceId:occurrence.id});
  await db.query("UPDATE recurring_trip_enrollment_occurrences SET priority_until=clock_timestamp()-interval '1 second' WHERE id=$1",[right.id]);
  expect((await priority.readForTrips(db.manager,[t.id])).get(t.id)?.rights??[]).toHaveLength(0);
  const ordinary=await db.transaction(m=>bookingWriter().create(m,outsider.id,inputForOutsider,{kind:'ORDINARY'}));
  expect(ordinary.booking.status).toBe(BookingStatus.PENDING);
});

async function protectedRecurringTrip(window={pickupWindowStart:'00:00',pickupWindowEnd:'23:59'},mode=EnrollmentMode.AUTO_BOOK) {
  const templateId=await enrollmentTemplate(),service=enrollments(),request=enrollmentInput(templateId);
  Object.assign(request.scope,window);
  request.mode=mode;
  const enrolled=await service.request(passenger.id,request);
  await service.approve(driver.id,{enrollmentId:enrolled.id,clientRequestId:randomUUID(),expectedVersion:enrolled.version});
  const preview=await recurring.previewRecurringBatch(driver.id,templateId);
  const batch=await recurring.publishRecurringBatch(driver.id,{templateId,clientRequestId:randomUUID(),expectedVersion:preview.template.version,dates:preview.dates.filter(d=>d.state==='ELIGIBLE').slice(0,1).map(d=>d.localDate)});
  const trip=await db.getRepository(Trip).findOneByOrFail({id:batch.tripIds[0]});
  const occurrence=await db.getRepository(RecurringTripOccurrence).findOneByOrFail({currentTripId:trip.id});
  const policy=await new SettingsService(db.getRepository(SystemSetting),db).getAppSettings();
  await db.transaction(m=>new RecurringPriorityService().initialize(m,trip,occurrence.id,new Date(),policy));
  const right=await db.getRepository(RecurringTripEnrollmentOccurrence).findOneByOrFail({enrollmentId:enrolled.id,occurrenceId:occurrence.id});
  return {trip,right,enrollmentId:enrolled.id};
}
it('retains priority inside accepted time bounds and releases it outside those bounds without restarting its deadline',async()=>{
  const {trip,right}=await protectedRecurringTrip({pickupWindowStart:'08:00',pickupWindowEnd:'08:10'});
  const first={tripId:trip.id,expectedRevision:1,departureTime:new Date(trip.departureTime.getTime()+5*60000)};
  const preview=await changes.previewTripChange(driver.id,first);
  await changes.changeTrip(driver.id,{...first,clientRequestId:randomUUID(),previewFingerprint:preview.previewFingerprint});
  const retained=await db.getRepository(RecurringTripEnrollmentOccurrence).findOneByOrFail({id:right.id});
  expect(retained.releasedAt).toBeNull();
  expect(retained.priorityUntil).toEqual(right.priorityUntil);
  const second={tripId:trip.id,expectedRevision:2,departureTime:new Date(trip.departureTime.getTime()+20*60000)};
  const secondPreview=await changes.previewTripChange(driver.id,second);
  await changes.changeTrip(driver.id,{...second,clientRequestId:randomUUID(),previewFingerprint:secondPreview.previewFingerprint});
  expect(await db.getRepository(RecurringTripEnrollmentOccurrence).findOneByOrFail({id:right.id})).toMatchObject({state:'OBSOLETE',releaseReason:'CONSENT_INVALIDATED'});
});
it('notifies an unclaimed recurring holder when the actual trip is canceled',async()=>{
  const {trip,enrollmentId}=await protectedRecurringTrip();
  const before=(await db.query('SELECT count(*)::int AS n FROM notifications WHERE recurring_enrollment_id=$1 AND recipient_id=$2',[enrollmentId,passenger.id]))[0].n;
  await changes.cancelTrip(driver.id,{tripId:trip.id,expectedRevision:1,clientRequestId:randomUUID(),explanation:'Không thể đi ngày này'});
  const after=(await db.query('SELECT count(*)::int AS n FROM notifications WHERE recurring_enrollment_id=$1 AND recipient_id=$2',[enrollmentId,passenger.id]))[0].n;
  expect(after).toBe(before+1);
  expect((await new RecurringPriorityService().readForTrips(db.manager,[trip.id])).get(trip.id).rights).toEqual([]);
});

function recurringBookings() {
  return new RecurringBookingService(db,bookingWriter(),new BookingRouteService(new SettingsService(db.getRepository(SystemSetting),db)),delivery,
    new RecurringWorkOutboxService(db),new RecurringPriorityService());
}
async function passengerWork(enrollmentId:string,occurrenceId:string) {
  return db.getRepository(RecurringWorkOutbox).findOneByOrFail({enrollmentId,occurrenceId});
}
it('auto-confirms approved recurring scope on a manual trip exactly once',async()=>{
  const {trip,right,enrollmentId}=await protectedRecurringTrip();
  const work=await passengerWork(enrollmentId,right.occurrenceId),service=recurringBookings();
  const result=await service.process(work.id);
  expect(result.state).toBe('BOOKED');
  expect(await db.getRepository(Booking).findOneByOrFail({id:result.bookingId})).toMatchObject({status:BookingStatus.CONFIRMED,seatsBooked:2,originalAcceptedPickupTime:trip.departureTime});
  expect((await service.process(work.id)).bookingId).toBe(result.bookingId);
  expect(await db.getRepository(Booking).count()).toBe(1);
  expect((await db.query('SELECT count(*)::int AS n FROM notifications WHERE booking_id=$1',[result.bookingId]))[0].n).toBe(2);
  expect((await new RecurringPriorityService().readForTrips(db.manager,[trip.id])).get(trip.id).rights).toEqual([]);
});

it.each([EnrollmentMode.AUTO_BOOK, EnrollmentMode.REMIND_TO_BOOK])('search acceptance: dated recurring booking (%s)', async (mode) => {
  const { trip, right, enrollmentId } = await protectedRecurringTrip(undefined, mode);
  const search = searchTrips(), criteria = tripSearchInput(trip);
  const work = await passengerWork(enrollmentId, right.occurrenceId), service = recurringBookings();
  const result = await service.process(work.id);
  if (mode === EnrollmentMode.REMIND_TO_BOOK) {
    expect(result.state).toBe('INVITED');
    expect((await search.search(criteria, passenger.id)).some(match => match.trip.id === trip.id)).toBe(true);
    const enrollment = await db.getRepository(RecurringTripEnrollment).findOneByOrFail({ id: enrollmentId });
    expect((await service.acceptInvitation(passenger.id, { enrollmentId, occurrenceId: right.occurrenceId,
      clientRequestId: randomUUID(), expectedVersion: enrollment.version })).state).toBe('BOOKED');
  } else {
    expect(result.state).toBe('BOOKED');
  }
  expect((await search.search(criteria, passenger.id)).some(match => match.trip.id === trip.id)).toBe(false);
});
it('invites reminder holders without booking, then confirms explicit owner acceptance without another driver approval',async()=>{
  const {right,enrollmentId}=await protectedRecurringTrip(undefined,EnrollmentMode.REMIND_TO_BOOK),service=recurringBookings();
  const work=await passengerWork(enrollmentId,right.occurrenceId);
  expect((await service.process(work.id)).state).toBe('INVITED');
  expect(await db.getRepository(Booking).count()).toBe(0);
  const enrollment=await db.getRepository(RecurringTripEnrollment).findOneByOrFail({id:enrollmentId});
  const accept={enrollmentId,occurrenceId:right.occurrenceId,clientRequestId:randomUUID(),expectedVersion:enrollment.version};
  await expect(service.acceptInvitation(driver.id,accept)).rejects.toThrow();
  const result=await service.acceptInvitation(passenger.id,accept);
  expect(result.state).toBe('BOOKED');
  expect((await service.acceptInvitation(passenger.id,accept)).bookingId).toBe(result.bookingId);
  expect(await db.getRepository(Booking).count()).toBe(1);
});
it('does not revive a declined dated invitation when queued work retries',async()=>{
  const {right,enrollmentId}=await protectedRecurringTrip(undefined,EnrollmentMode.REMIND_TO_BOOK),service=recurringBookings();
  const work=await passengerWork(enrollmentId,right.occurrenceId);
  await service.process(work.id);
  const enrollment=await db.getRepository(RecurringTripEnrollment).findOneByOrFail({id:enrollmentId});
  await service.declineInvitation(passenger.id,{enrollmentId,occurrenceId:right.occurrenceId,clientRequestId:randomUUID(),expectedVersion:enrollment.version});
  await service.process(work.id);
  expect(await db.getRepository(Booking).count()).toBe(0);
  expect(await db.getRepository(RecurringTripEnrollmentOccurrence).findOneByOrFail({id:right.id})).toMatchObject({state:'SKIPPED',releaseReason:'DECLINED'});
});

it('does not retroactively auto-book reminder occurrences when follow is enabled after publication',async()=>{
  const {right,enrollmentId}=await protectedRecurringTrip(undefined,EnrollmentMode.REMIND_TO_BOOK);
  const enrollment=await db.getRepository(RecurringTripEnrollment).findOneByOrFail({id:enrollmentId});
  await enrollments().changeMode(passenger.id,{enrollmentId,clientRequestId:randomUUID(),expectedVersion:enrollment.version,mode:EnrollmentMode.AUTO_BOOK});
  const work=await passengerWork(enrollmentId,right.occurrenceId);
  expect((await recurringBookings().process(work.id)).state).toBe('INVITED');
  expect(await db.getRepository(Booking).count()).toBe(0);
});

it('promotes a matching existing pending request without replacing its accepted appointment or duplicating the party',async()=>{
  const {trip,right,enrollmentId}=await protectedRecurringTrip();
  const request=await writerInput(trip);
  const pending=await db.transaction(m=>bookingWriter().create(m,passenger.id,request,{kind:'ORDINARY'}));
  expect(pending.booking.status).toBe(BookingStatus.PENDING);
  const result=await recurringBookings().process((await passengerWork(enrollmentId,right.occurrenceId)).id);
  expect(result.bookingId).toBe(pending.booking.id);
  expect(await db.getRepository(Booking).findOneByOrFail({id:result.bookingId})).toMatchObject({status:BookingStatus.CONFIRMED,
    seatsBooked:2,originalAcceptedPickupTime:pending.booking.originalAcceptedPickupTime});
  expect(await db.getRepository(Booking).count()).toBe(1);
});
it('preserves another confirmed appointment and skips automatic booking on its overlapping date',async()=>{
  const {trip,right,enrollmentId}=await protectedRecurringTrip();
  const other=await db.getRepository(User).save({fullName:'Tài xế khác',phone:'07'+randomUUID().replace(/\D/g,'').padEnd(8,'2').slice(0,8),passwordHash:'test-only'});
  const profile=await db.getRepository(DriverProfile).save({userId:other.id,verificationStatus:VerificationStatus.APPROVED});
  const car=await db.getRepository(Vehicle).save({driverProfileId:profile.id,vehicleType:VehicleType.CAR_4_SEATS,seatCapacity:4,
    isActive:true,verificationStatus:VerificationStatus.APPROVED,make:'Test',model:'Local',color:'Trắng',plateNumber:`TEST-${randomUUID().slice(0,8)}`});
  const otherTrip=await trips.createTrip(other.id,{...input(),vehicleId:car.id,departureTime:trip.departureTime,isInstantBooking:true});
  const existing=await db.transaction(async m=>bookingWriter().create(m,passenger.id,await writerInput(otherTrip),{kind:'ORDINARY'}));
  const result=await recurringBookings().process((await passengerWork(enrollmentId,right.occurrenceId)).id);
  expect(result).toMatchObject({state:'SKIPPED',reasonCode:'PASSENGER_SCHEDULE_CONFLICT'});
  expect(await db.getRepository(Booking).findOneByOrFail({id:existing.booking.id})).toMatchObject({status:BookingStatus.CONFIRMED,tripId:otherTrip.id});
  expect(await db.getRepository(Booking).count()).toBe(1);
});

function cancellation() {
  const notices=new BookingNotificationService(delivery);
  const commands=new BookingCommandService(db,bookingWriter(),notices,delivery);
  return new RecurringEnrollmentCancellationService(db,commands,delivery);
}
it('stops follow under its owner fence, preserves bookings and invalidates queued work',async()=>{
  const {trip,right,enrollmentId}=await protectedRecurringTrip();
  const existing=await booking(trip);
  const row=await db.getRepository(RecurringTripEnrollment).findOneByOrFail({id:enrollmentId});
  await expect(cancellation().stop(randomUUID(),{enrollmentId,expectedVersion:row.version,clientRequestId:randomUUID()})).rejects.toThrow();
  const request={enrollmentId,expectedVersion:row.version,clientRequestId:randomUUID()};
  const result=await cancellation().stop(driver.id,request);
  expect(result.status).toBe(EnrollmentStatus.STOPPED);
  expect((await cancellation().stop(driver.id,request)).version).toBe(result.version);
  expect((await db.getRepository(Booking).findOneByOrFail({id:existing.id})).status).toBe(BookingStatus.CONFIRMED);
  expect((await passengerWork(enrollmentId,right.occurrenceId)).state).toBe('OBSOLETE');
  await recurringBookings().process((await passengerWork(enrollmentId,right.occurrenceId)).id);
  expect(await db.getRepository(Booking).count()).toBe(1);
});
it('persists skipped departure dates and never recreates their invitation on retry',async()=>{
  const {right,enrollmentId}=await protectedRecurringTrip();
  const occurrence=await db.getRepository(RecurringTripOccurrence).findOneByOrFail({id:right.occurrenceId});
  const row=await db.getRepository(RecurringTripEnrollment).findOneByOrFail({id:enrollmentId});
  const request={enrollmentId,expectedVersion:row.version,clientRequestId:randomUUID(),fromLocalDate:occurrence.localDate,throughLocalDate:occurrence.localDate};
  await cancellation().skip(passenger.id,request);
  await cancellation().skip(passenger.id,request);
  await recurringBookings().process((await passengerWork(enrollmentId,right.occurrenceId)).id);
  expect(await db.getRepository(Booking).count()).toBe(0);
  expect((await db.getRepository(RecurringTripEnrollmentOccurrence).findOneByOrFail({id:right.id})).releaseReason).toBe('SKIPPED');
  expect((await db.query('SELECT * FROM recurring_trip_enrollment_exceptions WHERE enrollment_id=$1',[enrollmentId])).length).toBe(1);
});
it('binds bulk cancellation to reviewed owner IDs and preserves new or boarded bookings with replayable results',async()=>{
  const {trip,enrollmentId}=await protectedRecurringTrip();
  const first=await booking(trip),boarded=await booking(trip);
  const preview=await cancellation().previewCancellation(passenger.id,enrollmentId);
  expect(preview.bookings.filter(b=>b.eligible)).toHaveLength(2);
  const unseen=await booking(trip);
  await expect(cancellation().cancelSelected(passenger.id,{enrollmentId,clientRequestId:randomUUID(),previewToken:preview.previewToken,bookingIds:[unseen.id]})).rejects.toThrow();
  await db.query("INSERT INTO booking_stop_events(booking_id,event_type) VALUES($1,'BOARD')",[boarded.id]);
  const request={enrollmentId,clientRequestId:randomUUID(),previewToken:preview.previewToken,bookingIds:[first.id,boarded.id]};
  const result=await cancellation().cancelSelected(passenger.id,request);
  expect(result.stopped).toBe(true);
  expect(result.outcomes).toEqual(expect.arrayContaining([{bookingId:first.id,state:'CANCELLED'},{bookingId:boarded.id,state:'PRESERVED',reason:'Khách đã lên xe.'}]));
  expect(await cancellation().cancelSelected(passenger.id,request)).toEqual(result);
  expect((await db.getRepository(Booking).findOneByOrFail({id:unseen.id})).status).toBe(BookingStatus.CONFIRMED);
  expect((await db.getRepository(Booking).findOneByOrFail({id:boarded.id})).status).toBe(BookingStatus.CONFIRMED);
  expect((await db.query("SELECT reason FROM recurring_trip_enrollment_exceptions WHERE enrollment_id=$1",[enrollmentId]))[0].reason).toBe('CANCELLED');
});
it('fences a worker already waiting on the template before stop acknowledgment, even with a stale stop version',async()=>{
  const {enrollmentId,right}=await protectedRecurringTrip();
  const enrollment=await db.getRepository(RecurringTripEnrollment).findOneByOrFail({id:enrollmentId});
  const gate=db.createQueryRunner();await gate.connect();await gate.startTransaction();
  const [{pid}]=await gate.query('SELECT pg_backend_pid() AS pid');
  await gate.query('SELECT id FROM recurring_trip_templates WHERE id=$1 FOR UPDATE',[enrollment.templateId]);
  let stop:Promise<RecurringTripEnrollment>,worker:ReturnType<RecurringBookingService['process']>;
  try {
    stop=cancellation().stop(passenger.id,{enrollmentId,expectedVersion:1,clientRequestId:randomUUID()});
    const until=Date.now()+4000;
    let waiting=false;
    while(Date.now()<until) {
      const [state]=await db.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND $1::int=ANY(pg_blocking_pids(pid))) AS waiting",[pid]);
      if(state.waiting){waiting=true;break;}
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    expect(waiting).toBe(true);
    worker=recurringBookings().process((await passengerWork(enrollmentId,right.occurrenceId)).id);
    await gate.commitTransaction();
    expect((await stop).status).toBe(EnrollmentStatus.STOPPED);
    await worker;
    expect(await db.getRepository(Booking).count()).toBe(0);
    expect((await passengerWork(enrollmentId,right.occurrenceId)).state).toBe('OBSOLETE');
  } finally {if(gate.isTransactionActive) await gate.rollbackTransaction();await gate.release();await Promise.allSettled([stop,worker].filter(Boolean));}
});
it('suppresses a delayed invitation push after stop without deleting its historical inbox item',async()=>{
  const {enrollmentId,right}=await protectedRecurringTrip(undefined,EnrollmentMode.REMIND_TO_BOOK);
  await recurringBookings().process((await passengerWork(enrollmentId,right.occurrenceId)).id);
  const [notice]=await db.query("SELECT id FROM notifications WHERE recurring_enrollment_id=$1 AND notification_type='recurring.enrollment.invited'",[enrollmentId]);
  expect(await recurringInvitationIsCurrent(db.manager,notice.id)).toBe(true);
  await cancellation().stop(passenger.id,{enrollmentId,clientRequestId:randomUUID(),expectedVersion:1});
  expect(await recurringInvitationIsCurrent(db.manager,notice.id)).toBe(false);
  expect((await db.query('SELECT id FROM notifications WHERE id=$1',[notice.id])).length).toBe(1);
});
function automation() {
  return new RecurringAutomationService(db,recurring,publication,new SettingsService(db.getRepository(SystemSetting),db),
    new RecurringWorkOutboxService(db),{enqueue:async()=>{}} as never,delivery);
}
async function generationWork(templateId:string,dates:string[]) {
  const template=await db.getRepository(RecurringTripTemplate).findOneByOrFail({id:templateId});
  return db.transaction(m=>new RecurringWorkOutboxService(db).persist(m,{operationKey:`test-generation:${randomUUID()}`,kind:RecurringWorkKind.GENERATE_BATCH,
    templateId,templateVersion:template.version,authorizationVersion:template.automationAuthorizationVersion,dates,dueAt:new Date()}));
}
it('requires an initial reviewed batch before opt-in and fences generation after disabling automation',async()=>{
  const request=await batch(),service=automation();
  await expect(service.setMode(driver.id,{templateId:request.templateId,clientRequestId:randomUUID(),expectedVersion:1,mode:PublicationMode.AUTOMATIC})).rejects.toThrow();
  await recurring.publishRecurringBatch(driver.id,{...request,dates:request.dates.slice(0,1)});
  const enabled=await service.setMode(driver.id,{templateId:request.templateId,clientRequestId:randomUUID(),expectedVersion:1,mode:PublicationMode.AUTOMATIC});
  const id=await generationWork(request.templateId,request.dates.slice(1));
  await service.setMode(driver.id,{templateId:request.templateId,clientRequestId:randomUUID(),expectedVersion:enabled.version,mode:PublicationMode.REMINDER_ONLY});
  expect((await service.generate(id)).state).toBe('OBSOLETE');
  expect(await db.getRepository(Trip).count()).toBe(1);
});
it('serializes due scans and publishes a recoverable immutable missing batch exactly once',async()=>{
  const request=await batch(),service=automation();
  await recurring.publishRecurringBatch(driver.id,{...request,dates:request.dates.slice(0,1)});
  await service.setMode(driver.id,{templateId:request.templateId,clientRequestId:randomUUID(),expectedVersion:1,mode:PublicationMode.AUTOMATIC});
  await db.query("UPDATE recurring_trip_templates SET next_check_at=clock_timestamp()-interval '1 day' WHERE id=$1",[request.templateId]);
  await Promise.all([service.scheduleDue(),automation().scheduleDue()]);
  const jobs=await db.getRepository(RecurringWorkOutbox).findBy({templateId:request.templateId,kind:RecurringWorkKind.GENERATE_BATCH});
  expect(jobs).toHaveLength(1);
  const result=await service.generate(jobs[0].id);
  expect(result.state).toBe('PUBLISHED');
  expect(result.tripIds).toHaveLength(jobs[0].dates.length);
  expect((await service.generate(jobs[0].id)).tripIds).toEqual(result.tripIds);
  expect(await db.getRepository(Trip).count()).toBe(7);
});
it('rolls back all intended automatic dates when one conflicts and never shifts their dates',async()=>{
  const request=await batch(),service=automation();
  await recurring.publishRecurringBatch(driver.id,{...request,dates:request.dates.slice(0,1)});
  await service.setMode(driver.id,{templateId:request.templateId,clientRequestId:randomUUID(),expectedVersion:1,mode:PublicationMode.AUTOMATIC});
  const preview=await recurring.previewRecurringBatch(driver.id,request.templateId);
  const dates=preview.dates.filter(d=>d.state==='ELIGIBLE').slice(0,2);
  const id=await generationWork(request.templateId,dates.map(d=>d.localDate));
  await trips.createTrip(driver.id,{...input(),departureTime:dates[0].departureTime});
  const result=await service.generate(id);
  expect(result.state).toBe('BLOCKED');
  expect(result.tripIds).toEqual([]);
  expect(await db.getRepository(Trip).count()).toBe(2);
  expect((await new RecurringWorkOutboxService(db).read(id)).dates).toEqual(dates.map(d=>d.localDate));
});
it('keeps reminder-only publication truthful and deduplicates unchanged reviewable dates',async()=>{
  const request=await batch(),service=automation();
  await recurring.publishRecurringBatch(driver.id,{...request,dates:request.dates.slice(0,1)});
  const due=()=>db.query("UPDATE recurring_trip_templates SET next_check_at=clock_timestamp()-interval '1 day' WHERE id=$1",[request.templateId]);
  await due();const ids=await service.scheduleDue();expect(ids).toHaveLength(1);
  expect((await new RecurringWorkOutboxService(db).read(ids[0])).kind).toBe(RecurringWorkKind.SEND_PUBLICATION_REMINDER);
  expect((await service.sendPublicationReminder(ids[0])).state).toBe('REMINDED');
  expect(await db.getRepository(Trip).count()).toBe(1);
  const [notice]=await db.query("SELECT * FROM notifications WHERE recurring_template_id=$1 AND notification_type='recurring.publication.reminder'",[request.templateId]);
  expect(notice.trip_id).toBeNull();expect(notice.body).toContain('Chưa có chuyến nào được đăng');
  await due();expect(await service.scheduleDue()).toEqual([]);
});
it('uses actual occurrence publication time when enrollment approval follows transaction start',async()=>{
  const templateId=await enrollmentTemplate(),requested=await enrollments().request(passenger.id,enrollmentInput(templateId));
  const preview=await recurring.previewRecurringBatch(driver.id,templateId);
  const runner=db.createQueryRunner();await runner.connect();await runner.startTransaction();
  try {
    await enrollments().approve(driver.id,{enrollmentId:requested.id,expectedVersion:requested.version,clientRequestId:randomUUID()});
    const generated:Trip[]=[],workIds:string[]=[];
    const result=await recurring.publishInTransaction(runner.manager,driver.id,{templateId,expectedVersion:1,clientRequestId:randomUUID(),
      dates:preview.dates.filter(d=>d.state==='ELIGIBLE').slice(0,1).map(d=>d.localDate)},generated,workIds);
    await runner.commitTransaction();
    expect(await db.getRepository(RecurringTripEnrollmentOccurrence).countBy({enrollmentId:requested.id,tripId:result.tripIds[0]})).toBe(1);
    expect(workIds).toHaveLength(1);
  } finally {if(runner.isTransactionActive)await runner.rollbackTransaction();await runner.release();}
});
it('pages only the requested public recurring schedule and binds private enrollment cursors to their JWT owner',async()=>{
  const {right,enrollmentId}=await protectedRecurringTrip(),calendar=new RecurringCalendarService(db),queries=new RecurringEnrollmentQueryService(db, avatarStorage);
  const own=await queries.detail(passenger.id,enrollmentId);
  const publicPage=await calendar.schedule(passenger.id,own.templateId,1);
  expect(publicPage.items).toHaveLength(1);expect(publicPage.hasNextPage).toBe(true);
  expect(publicPage.template).not.toHaveProperty('prepared');
  expect(publicPage.template).not.toHaveProperty('publicationMode');
  const next=await calendar.schedule(passenger.id,own.templateId,1,publicPage.endCursor);
  expect(next.items[0].id).not.toBe(publicPage.items[0].id);
  await expect(queries.detail(randomUUID(),enrollmentId)).rejects.toThrow();
  await expect(queries.driver(passenger.id,own.templateId)).rejects.toThrow();
  const mine=await queries.mine(passenger.id,1);
  expect(mine.items[0].id).toBe(enrollmentId);
  await expect(queries.mine(driver.id,1,mine.endCursor)).rejects.toThrow();
  const dates=await queries.occurrences(passenger.id,enrollmentId);
  expect(dates.items[0].id).toBe(right.id);
});
it('shows recurring tags from persisted associations while restricting enrollment tags and oversight',async()=>{
  const {trip,right,enrollmentId}=await protectedRecurringTrip();
  const result=await recurringBookings().process((await passengerWork(enrollmentId,right.occurrenceId)).id);
  const detail=await trips.findTripById(trip.id);
  expect(detail.recurringOccurrenceId).toBe(right.occurrenceId);
  const queries=new BookingQueryService(db);
  expect((await queries.findForActor(passenger.id,result.bookingId)).recurringEnrollment).toBeNull();
  expect((await queries.findForActor(driver.id,result.bookingId)).recurringEnrollment).toMatchObject({enrollmentId,status:'APPROVED',mode:'AUTO_BOOK'});
  const audit=new RecurringAuditService(db);
  await expect(audit.enrollmentChanges(UserRole.USER,{})).rejects.toThrow();
  const changes=await audit.enrollmentChanges(UserRole.ADMIN,{templateId:detail.recurringTemplateId,first:1});
  expect(changes.hasNextPage).toBe(true);expect(changes.items[0].notices.scope).toBe('ENROLLMENT');
  const work=await audit.work(UserRole.ADMIN,{templateId:detail.recurringTemplateId});
  expect(work.items[0].state).toBe('DONE');expect(work.items[0].notices.providerAcceptedCount).toBe(0);
});
it('retains historical recurring association while the public calendar follows a real replacement trip',async()=>{
  const {trip,right,enrollmentId}=await protectedRecurringTrip();
  const request={tripId:trip.id,expectedRevision:1,departureTime:new Date(trip.departureTime.getTime()+31*60000)};
  const preview=await changes.previewTripChange(driver.id,request);
  const replaced=await changes.changeTrip(driver.id,{...request,clientRequestId:randomUUID(),previewFingerprint:preview.previewFingerprint,confirmReplacement:true});
  const old=await trips.findTripById(trip.id),current=await trips.findTripById(replaced.replacementTripId);
  expect(old.recurringOccurrenceId).toBe(right.occurrenceId);expect(current.recurringOccurrenceId).toBe(right.occurrenceId);
  const schedule=await new RecurringCalendarService(db).schedule(passenger.id,current.recurringTemplateId);
  expect(schedule.items.some(row=>row.tripId===current.id)).toBe(true);expect(schedule.items.some(row=>row.tripId===old.id)).toBe(false);
  const dated=await new RecurringEnrollmentQueryService(db, avatarStorage).occurrences(passenger.id,enrollmentId);
  expect(dated.items[0]).toMatchObject({tripId:old.id,currentTripId:current.id,state:'OBSOLETE'});
});

const avatarStorage = {
  isGoogleAvatar: () => false,
  getReadSasUrl: async () => { throw new Error('Storage unavailable in integration tests'); },
} as unknown as StorageService;
