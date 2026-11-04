import { positionKey } from "../src/modules/trips/utils/trip-position-key";
/** Isolated local acceptance only. Never reads .env or application DB settings. */
import "reflect-metadata";
import assert = require("node:assert/strict");
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { DataSource } from "typeorm";
import Redis from "ioredis";
import { AddJourneyOperationsAndReviews1793068800000 } from "../src/core/database/migrations/1793068800000-AddJourneyOperationsAndReviews";
import { ActiveItineraryService } from "../src/modules/trips/services/active/active-itinerary.service";
import { ActiveTripQueryService } from "../src/modules/trips/services/active/active-trip-query.service";
import { BookingOperationContextService } from "../src/modules/bookings/services/booking-operation-context.service";
import { BookingOperationService } from "../src/modules/bookings/services/booking-operation.service";
import { BoardingCodeService } from "../src/modules/bookings/services/boarding-code.service";
import { FinalizedFareService } from "../src/modules/bookings/services/finalized-fare.service";
import { TripJourneyOperationService } from "../src/modules/bookings/services/journey/trip-journey-operation.service";
import { OperationEvidenceCleanupService } from "../src/modules/trips/services/lifecycle/operation-evidence-cleanup.service";
import { ReviewsService } from "../src/modules/reviews/services/reviews.service";
import { NotificationDeliveryService } from "../src/modules/notifications/services/notification-delivery.service";
import { resolveSettings } from "../src/modules/settings/settings.registry";
const inspect = (name: string) =>
  JSON.parse(
    execFileSync("docker", ["inspect", name], { encoding: "utf8" }),
  )[0];
const pgContainer = inspect("routeshare-journey-pg-20261025"),
  redisContainer = inspect("routeshare-journey-redis-20261025");
function port(container: ReturnType<typeof inspect>, key: string): number {
  const p = container.NetworkSettings.Ports[key][0];
  assert.equal(p.HostIp, "127.0.0.1");
  return Number(p.HostPort);
}
const db = new DataSource({
  type: "postgres",
  host: "127.0.0.1",
  port: port(pgContainer, "5432/tcp"),
  username: "postgres",
  password: "local_journey_only",
  database: "journey_check",
  synchronize: false,
  entities: [],
});
const client = new Redis({
  host: "127.0.0.1",
  port: port(redisContainer, "6379/tcp"),
  maxRetriesPerRequest: 1,
});
const adapter = {
  evalStrict: (script: string, keys: string[], args: string[] = []) =>
    client.eval(script, keys.length, ...keys, ...args),
  getJsonStrict: async (key: string) => {
    const v = await client.get(key);
    return v ? JSON.parse(v) : null;
  },
};
const schema = `
 CREATE TABLE users(id uuid PRIMARY KEY,full_name text NOT NULL,rating_as_driver numeric DEFAULT 0,rating_as_passenger numeric DEFAULT 0);
 CREATE TABLE trips(id uuid PRIMARY KEY,driver_id uuid REFERENCES users(id),status text NOT NULL,route_polyline text,actual_started_at timestamptz DEFAULT now());
 CREATE TABLE system_settings(setting_key text PRIMARY KEY,setting_value text NOT NULL);
 CREATE TABLE trip_stops(id uuid PRIMARY KEY,trip_id uuid REFERENCES trips(id),sequence_order integer,stop_name text,latitude numeric,longitude numeric,planned_arrival_time timestamptz,planned_departure_time timestamptz,stop_type text);
 CREATE TABLE trip_route_legs(id uuid PRIMARY KEY,trip_id uuid REFERENCES trips(id),distance_meters integer,duration_seconds integer,geometry geometry(LineString,4326));
 CREATE TABLE trip_legs(id uuid PRIMARY KEY,trip_id uuid REFERENCES trips(id),route_leg_id uuid REFERENCES trip_route_legs(id),sequence_order integer,distance_meters integer,cost_per_km numeric);
 CREATE TABLE bookings(id uuid PRIMARY KEY,trip_id uuid REFERENCES trips(id),passenger_id uuid REFERENCES users(id),status text NOT NULL,transition_version integer DEFAULT 1,
  pickup_trip_leg_id uuid,dropoff_trip_leg_id uuid,pickup_fraction numeric(12,9),dropoff_fraction numeric(12,9),pickup_location geometry(Point,4326),dropoff_location geometry(Point,4326),
  planned_pickup_time timestamptz,planned_dropoff_time timestamptz,pickup_label text,dropoff_label text,seats_booked integer,cancelled_at timestamptz,cancelled_by uuid,
  fare_status text DEFAULT 'ESTIMATED',discount_percent numeric DEFAULT 0,base_amount numeric(12,2),discount_amount numeric(12,2),total_amount numeric(12,2),platform_fee numeric(12,2),driver_earnings numeric(12,2));
 CREATE TABLE booking_segments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid REFERENCES bookings(id),trip_id uuid REFERENCES trips(id),trip_leg_id uuid REFERENCES trip_legs(id),start_fraction numeric(12,9),end_fraction numeric(12,9),seats_booked integer,segment_amount numeric(12,2) DEFAULT 0,finalized_at timestamptz);
 CREATE TABLE notifications(id uuid PRIMARY KEY,event_id uuid,recipient_id uuid,notification_type text,booking_id uuid,trip_id uuid,aggregate_version integer,title text,body text,UNIQUE(event_id,recipient_id,notification_type));`;
const ids = {
  driver: randomUUID(),
  p1: randomUUID(),
  p2: randomUUID(),
  p3: randomUUID(),
  trip: randomUUID(),
  leg: randomUUID(),
  route: randomUUID(),
  start: randomUUID(),
  rest: randomUUID(),
  end: randomUUID(),
  b1: randomUUID(),
  b2: randomUUID(),
  b3: randomUUID(),
};
let phase = "setup";
async function run() {
  phase = "connect/migrate";
  await db.initialize();
  await db.query("CREATE EXTENSION IF NOT EXISTS postgis");
  await db.query("CREATE EXTENSION IF NOT EXISTS pgcrypto");
  await db.query("DROP SCHEMA IF EXISTS journey_check CASCADE");
  await db.query("CREATE SCHEMA journey_check");
  await db.query("SET search_path TO journey_check,public");
  // Ensure every transaction connection uses this isolated schema too.
  await db.destroy();
  Object.assign(db.options, {
    extra: { options: "-c search_path=journey_check,public" },
  });
  await db.initialize();
  await db.query(schema);
  const migration = new AddJourneyOperationsAndReviews1793068800000();
  const runner = db.createQueryRunner();
  await migration.up(runner);
  await runner.release();
  phase = "fixture";
  for (const [id, name] of [
    [ids.driver, "Driver"],
    [ids.p1, "Passenger One"],
    [ids.p2, "Passenger Two"],
    [ids.p3, "Absent Passenger"],
  ])
    await db.query("INSERT INTO users(id,full_name) VALUES($1,$2)", [id, name]);
  await db.query(
    "INSERT INTO trips(id,driver_id,status) VALUES($1,$2,'IN_PROGRESS')",
    [ids.trip, ids.driver],
  );
  for (const [id, seq, name, lon, kind] of [
    [ids.start, 0, "Start", 106, "ORIGIN"],
    [ids.rest, 1, "Rest", 106.0005, "WAYPOINT"],
    [ids.end, 2, "End", 106.001, "DESTINATION"],
  ] as const)
    await db.query(
      "INSERT INTO trip_stops VALUES($1,$2,$3,$4,10,$5,now(),now()+interval '1 minute',$6)",
      [id, ids.trip, seq, name, lon, kind],
    );
  // One published leg suffices for partial interval allocation; rest is at the saved intermediate occurrence.
  await db.query(
    "INSERT INTO trip_route_legs VALUES($1,$2,1000,600,ST_GeomFromText('LINESTRING(106 10,106.001 10)',4326))",
    [ids.route, ids.trip],
  );
  await db.query("INSERT INTO trip_legs VALUES($1,$2,$3,0,1000,1000)", [
    ids.leg,
    ids.trip,
    ids.route,
  ]);
  // Match the fixed-leg stop convention: the synthetic rest sits at the end of leg 0.
  await db.query("UPDATE trip_stops SET sequence_order=0 WHERE id=$1", [
    ids.rest,
  ]);
  for (const [id, p, a, z, seats] of [
    [ids.b1, ids.p1, 0.25, 0.75, 2],
    [ids.b2, ids.p2, 0.25, 1, 1],
    [ids.b3, ids.p3, 0, 0.25, 1],
  ] as const) {
    await db.query(
      `INSERT INTO bookings(id,trip_id,passenger_id,status,pickup_trip_leg_id,dropoff_trip_leg_id,pickup_fraction,dropoff_fraction,pickup_location,dropoff_location,planned_pickup_time,planned_dropoff_time,pickup_label,dropoff_label,seats_booked)
   VALUES($1,$2,$3,'CONFIRMED',$4,$4,$5::numeric,$6::numeric,ST_SetSRID(ST_MakePoint(106+($5::numeric)::float*.001,10),4326),ST_SetSRID(ST_MakePoint(106+($6::numeric)::float*.001,10),4326),now()-interval '1 minute',now()+interval '20 minutes','Pickup','Dropoff',$7)`,
      [id, ids.trip, p, ids.leg, a, z, seats],
    );
    await db.query(
      "INSERT INTO booking_segments(booking_id,trip_id,trip_leg_id,start_fraction,end_fraction,seats_booked) VALUES($1,$2,$3,$4,$5,$6)",
      [id, ids.trip, ids.leg, a, z, seats],
    );
  }
  const settings = { getAppSettings: async () => resolveSettings([]) };
  const itinerary = new ActiveItineraryService(db),
    codes = new BoardingCodeService(adapter as never);
  const context = new BookingOperationContextService(
    db,
    adapter as never,
    settings as never,
    itinerary,
  );
  let pushes = 0;
  const delivery = new NotificationDeliveryService({
    sendToUsers: async () => {
      pushes++;
    },
  } as never);
  const op = new BookingOperationService(db, context, codes, delivery),
    reviews = new ReviewsService(db);
  const journey = new TripJourneyOperationService(
    db,
    context,
    itinerary,
    new FinalizedFareService(),
    delivery,
    codes,
  );
  const views = new ActiveTripQueryService(
    db,
    adapter as never,
    settings as never,
    itinerary,
  );
  let seq = 0;
  const gps = async (f: number) =>
    client.set(
      positionKey(ids.trip),
      JSON.stringify({
        quality: "USABLE",
        routeLegId: ids.leg,
        fraction: f,
        routeMeters: f * 1000,
        latitude: 10,
        longitude: 106 + f * 0.001,
        accuracyMeters: 5,
        sampledAt: new Date(),
        receivedAt: new Date(),
        sampleSequence: ++seq,
      }),
      "EX",
      120,
    );
  phase = "absence";
  await gps(0);
  await assert.rejects(() => op.getCode(ids.driver, ids.b1));
  await op.arrive(ids.driver, ids.b3);
  await op.reportAbsence(ids.driver, ids.b3, "No group present");
  await op.reportAbsence(ids.driver, ids.b3);
  await assert.rejects(() => op.getCode(ids.p3, ids.b3));
  await assert.rejects(() =>
    reviews.submitPassenger(ids.p3, { bookingId: ids.b3, rating: 5 }),
  );
  await assert.rejects(() => views.getView(ids.p3, ids.trip, ids.b3));
  phase = "code-budget";
  const budget = randomUUID();
  await client.set(`boarding:code:${budget}`, "budget:0047", "EX", 86400);
  for (let n = 0; n < 5; n++)
    await assert.rejects(() => codes.verify(budget, "1234"));
  await assert.rejects(() => codes.verify(budget, "0047"));
  await client.del(`boarding:code:${budget}`);
  await codes.issue(budget);
  await assert.rejects(() => codes.verify(budget, "0047"));
  // Move rest to the leg end for this one-leg fixture, after customer 1's dropoff.
  await db.query(
    "UPDATE trip_stops SET sequence_order=1,longitude=106.001 WHERE id=$1",
    [ids.rest],
  );
  await gps(0.25);
  await client.set(`boarding:code:${ids.b1}`, "leading-zero:0047", "EX", 86400);
  assert.equal(await op.getCode(ids.p1, ids.b1), "0047");
  await op.arrive(ids.driver, ids.b1);
  phase = "rollback";
  const fail = new BookingOperationService(db, context, codes, {
    persist: async () => {
      throw new Error("forced rollback");
    },
  } as never);
  await assert.rejects(() => fail.board(ids.driver, ids.b1, "0047"));
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM booking_stop_events WHERE event_type='BOARD'",
      )
    )[0].n,
    0,
  );
  assert.equal(
    await client.get(`boarding:code:${ids.b1}`),
    "leading-zero:0047",
  );
  phase = "boarding";
  await op.board(ids.driver, ids.b1, "0047");
  await op.board(ids.driver, ids.b1, "9999");
  assert.equal(await client.get(`boarding:code:${ids.b1}`), null);
  await assert.rejects(() => op.getCode(ids.p1, ids.b1));
  await assert.rejects(() => journey.complete(ids.driver, ids.trip));
  await assert.rejects(() => op.alight(ids.driver, ids.b1));
  const second = await op.getCode(ids.p2, ids.b2);
  await op.arrive(ids.driver, ids.b2);
  await op.board(ids.driver, ids.b2, second);
  assert.equal(
    (await views.getView(ids.p1, ids.trip, ids.b1)).role,
    "PASSENGER",
  );
  phase = "alighting";
  await gps(0.75);
  await op.alight(ids.driver, ids.b1);
  await op.alight(ids.driver, ids.b1);
  await assert.rejects(() => views.getView(ids.p1, ids.trip, ids.b1));
  assert.equal((await views.myActiveTrips(ids.p1)).length, 0);
  assert.equal((await reviews.invitations(ids.p1)).length, 1);
  await reviews.submitPassenger(ids.p1, {
    bookingId: ids.b1,
    rating: 5,
    feedbackCodes: ["CLEAN_CAR"],
  });
  await reviews.submitPassenger(ids.p1, {
    bookingId: ids.b1,
    rating: 5,
    feedbackCodes: ["CLEAN_CAR"],
  });
  await assert.rejects(() =>
    reviews.submitPassenger(ids.p1, { bookingId: ids.b1, rating: 4 }),
  );
  await assert.rejects(() =>
    reviews.submitDriver(ids.driver, ids.trip, [
      { bookingId: ids.b1, rating: 5 },
    ]),
  );
  phase = "rest/finish";
  await gps(1);
  await op.alight(ids.driver, ids.b2);
  await journey.rest(ids.driver, ids.trip, ids.rest, false);
  await assert.rejects(() =>
    journey.rest(ids.driver, ids.trip, ids.rest, true),
  );
  await db.query(
    "UPDATE trip_operation_events SET occurred_at=now()-interval '61 seconds' WHERE event_type='REST_ARRIVE'",
  );
  await journey.rest(ids.driver, ids.trip, ids.rest, true);
  await db.query(
    "UPDATE system_settings SET setting_value='30' WHERE setting_key='platform_fee_percent'",
  );
  await journey.complete(ids.driver, ids.trip);
  const before = await db.query("SELECT count(*)::int n FROM notifications");
  await journey.complete(ids.driver, ids.trip);
  assert.deepEqual(
    await db.query("SELECT count(*)::int n FROM notifications"),
    before,
  );
  const fare = await db.query(
    "SELECT id,base_amount,total_amount,platform_fee,driver_earnings,fare_status,status FROM bookings ORDER BY id",
  );
  const one = fare.find((b) => b.id === ids.b1),
    two = fare.find((b) => b.id === ids.b2),
    absent = fare.find((b) => b.id === ids.b3);
  assert.equal(one.base_amount, "333.33");
  assert.equal(two.base_amount, "416.67");
  assert.equal(one.platform_fee, "33.33");
  assert.equal(two.platform_fee, "41.67");
  assert.equal(one.driver_earnings, "300.00");
  assert.equal(two.driver_earnings, "375.00");
  assert.equal(absent.total_amount, "0.00");
  phase = "reviews";
  const payload = [
    { bookingId: ids.b1, rating: 5 },
    { bookingId: ids.b2, rating: 3, feedbackCodes: ["POLITE"] },
  ];
  await assert.rejects(() =>
    reviews.submitDriver(ids.driver, ids.trip, [
      payload[0],
      { bookingId: ids.b3, rating: 1 },
    ]),
  );
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int n FROM reviews WHERE reviewer_id=$1",
        [ids.driver],
      )
    )[0].n,
    0,
  );
  await Promise.all([
    reviews.submitDriver(ids.driver, ids.trip, payload),
    reviews.submitDriver(ids.driver, ids.trip, payload),
  ]);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int n FROM reviews WHERE reviewer_id=$1",
        [ids.driver],
      )
    )[0].n,
    2,
  );
  const invitation = (await reviews.invitations(ids.p2))[0];
  await assert.rejects(() =>
    reviews.acknowledge(ids.p1, invitation.invitationId!),
  );
  await reviews.acknowledge(ids.p2, invitation.invitationId!);
  await reviews.acknowledge(ids.p2, invitation.invitationId!);
  assert.equal((await reviews.invitations(ids.p2)).length, 0);
  await db.query(
    "UPDATE booking_stop_events SET evidence_expires_at=now()-interval '1 hour',dispute_held=(booking_id=$1 AND event_type='BOARD')",
    [ids.b1],
  );
  await new OperationEvidenceCleanupService(db).clean();
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int n FROM booking_stop_events WHERE location IS NOT NULL",
      )
    )[0].n,
    1,
  );
  assert.equal(
    (await db.query("SELECT count(*)::int n FROM booking_stop_events"))[0].n,
    4,
  );
  await assert.rejects(() => migration.down());
  assert(pushes > 0);
  // Race the actual BOARD and absence services on a new active booking.
  phase = "race";
  const race = {
    trip: randomUUID(),
    leg: randomUUID(),
    route: randomUUID(),
    booking: randomUUID(),
  };
  await db.query(
    "INSERT INTO trips(id,driver_id,status) VALUES($1,$2,'IN_PROGRESS')",
    [race.trip, ids.driver],
  );
  await db.query(
    "INSERT INTO trip_route_legs SELECT $1,$2,distance_meters,duration_seconds,geometry FROM trip_route_legs WHERE id=$3",
    [race.route, race.trip, ids.route],
  );
  await db.query(
    "INSERT INTO trip_legs SELECT $1,$2,$3,sequence_order,distance_meters,cost_per_km FROM trip_legs WHERE id=$4",
    [race.leg, race.trip, race.route, ids.leg],
  );
  for (const old of [ids.start, ids.end])
    await db.query(
      "INSERT INTO trip_stops SELECT $1,$2,sequence_order,stop_name,latitude,longitude,planned_arrival_time,planned_departure_time,stop_type FROM trip_stops WHERE id=$3",
      [randomUUID(), race.trip, old],
    );
  await db.query(
    `INSERT INTO bookings(id,trip_id,passenger_id,status,pickup_trip_leg_id,dropoff_trip_leg_id,pickup_fraction,dropoff_fraction,pickup_location,dropoff_location,planned_pickup_time,planned_dropoff_time,pickup_label,dropoff_label,seats_booked)
 SELECT $1,$2,passenger_id,'CONFIRMED',$3,$3,pickup_fraction,dropoff_fraction,pickup_location,dropoff_location,planned_pickup_time,planned_dropoff_time,pickup_label,dropoff_label,seats_booked FROM bookings WHERE id=$4`,
    [race.booking, race.trip, race.leg, ids.b3],
  );
  await client.set(
    positionKey(race.trip),
    JSON.stringify({
      quality: "USABLE",
      routeLegId: race.leg,
      fraction: 0,
      routeMeters: 0,
      latitude: 10,
      longitude: 106,
      accuracyMeters: 5,
      sampledAt: new Date(),
      receivedAt: new Date(),
      sampleSequence: 1,
    }),
    "EX",
    120,
  );
  await op.arrive(ids.driver, race.booking);
  const raceCode = await op.getCode(ids.p3, race.booking);
  const outcomes = await Promise.allSettled([
    op.board(ids.driver, race.booking, raceCode),
    op.reportAbsence(ids.driver, race.booking),
  ]);
  assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
  const [raced] = await db.query(
    "SELECT status,EXISTS(SELECT 1 FROM booking_stop_events WHERE booking_id=$1 AND event_type='BOARD') AS boarded FROM bookings WHERE id=$1",
    [race.booking],
  );
  assert.equal(raced.boarded, raced.status === "CONFIRMED");
  // Preserve legacy enum/table contents while applying the additive migration.
  phase = "legacy";
  const legacy = new DataSource({
    type: "postgres",
    host: "127.0.0.1",
    port: port(pgContainer, "5432/tcp"),
    username: "postgres",
    password: "local_journey_only",
    database: "journey_check",
    synchronize: false,
    entities: [],
    extra: { options: "-c search_path=journey_legacy,public" },
  });
  await db.query("DROP SCHEMA IF EXISTS journey_legacy CASCADE");
  await db.query("CREATE SCHEMA journey_legacy");
  await legacy.initialize();
  try {
    await legacy.query(schema);
    await legacy.query(`CREATE TYPE review_role AS ENUM('AS_DRIVER','AS_PASSENGER');
   CREATE TABLE reviews(id uuid PRIMARY KEY,trip_id uuid REFERENCES trips(id),booking_id uuid REFERENCES bookings(id),reviewer_id uuid REFERENCES users(id),reviewee_id uuid REFERENCES users(id),role review_role,rating integer,comment text,created_at timestamptz DEFAULT now());
   CREATE TABLE booking_stop_events(id uuid PRIMARY KEY,booking_id uuid REFERENCES bookings(id),trip_leg_id uuid REFERENCES trip_legs(id),route_fraction numeric,location geometry(Point,4326) NOT NULL,event_type text,occurred_at timestamptz DEFAULT now(),created_at timestamptz DEFAULT now(),created_by uuid REFERENCES users(id),notes text);`);
    await legacy.query(
      "INSERT INTO users(id,full_name) VALUES($1,'Legacy driver'),($2,'Legacy passenger')",
      [ids.driver, ids.p1],
    );
    await legacy.query(
      "INSERT INTO trips(id,driver_id,status) VALUES($1,$2,'PUBLISHED')",
      [ids.trip, ids.driver],
    );
    await legacy.query(
      "INSERT INTO bookings(id,trip_id,passenger_id,status) VALUES($1,$2,$3,'CONFIRMED')",
      [ids.b1, ids.trip, ids.p1],
    );
    await legacy.query(
      "INSERT INTO reviews(id,trip_id,booking_id,reviewer_id,reviewee_id,role,rating) VALUES($1,$2,$3,$4,$5,'AS_DRIVER',0)",
      [randomUUID(), ids.trip, ids.b1, ids.p1, ids.driver],
    );
    const lr = legacy.createQueryRunner();
    await migration.up(lr);
    await lr.release();
    assert.equal(
      (await legacy.query("SELECT count(*)::int n FROM reviews"))[0].n,
      1,
    );
    await assert.rejects(() =>
      legacy.query(
        "INSERT INTO reviews(id,trip_id,booking_id,reviewer_id,reviewee_id,role,rating) VALUES($1,$2,$3,$4,$5,'AS_PASSENGER',6)",
        [randomUUID(), ids.trip, ids.b1, ids.driver, ids.p1],
      ),
    );
  } finally {
    await legacy.destroy();
  }
  console.log(
    "Local journey acceptance passed: fresh/legacy migration, concurrent BOARD/absence, Redis budget/leading zeros, rollback/idempotency, absence, ordered BOARD/ALIGHT/rest/completion, segment fares/10% snapshot, review batch atomicity/ownership, GPS revocation, evidence hold.",
  );
}
run()
  .finally(async () => {
    client.disconnect();
    if (db.isInitialized) await db.destroy();
  })
  .catch((error: unknown) => {
    const e = error as {
      name?: string;
      message?: string;
      code?: string;
      constraint?: string;
      stack?: string;
    };
    console.error(
      e.message?.replace(/local_journey_only/g, "[redacted]").slice(0, 200),
    );
    console.error(
      "Local journey acceptance failed:",
      phase,
      e.name,
      e.code ?? "",
      e.constraint ?? "",
    );
    console.error(
      e.stack
        ?.split("\n")
        .filter((l) => l.includes("check-journey-operations.local.ts"))
        .join("\n"),
    );
    process.exitCode = 1;
  });
