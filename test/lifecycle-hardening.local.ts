import { TripLifecycleSchedulerService } from "../src/modules/trips/services/lifecycle/trip-lifecycle-scheduler.service";
// Isolated local verification only. No .env is loaded and all endpoints are fixed to loopback.
import 'reflect-metadata';
import { strict as assert } from 'assert';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { Queue } from 'bullmq';
import { HardenTripLifecycle1727400000000 } from '../src/core/database/migrations/1727400000000-HardenTripLifecycle';
import { DriverViolationService } from '../src/modules/drivers/services/driver-violation.service';
import { TripNoShowDetectedEvent } from '../src/modules/trips/events/trip-no-show.event';
import { FirebaseNotificationService } from '../src/modules/notifications/services/firebase-notification.service';
import { UserPushToken } from '../src/modules/notifications/entities/user-push-token.entity';
import { CreateUserPushTokensTable1727300000000 } from '../src/core/database/migrations/1727300000000-CreateUserPushTokensTable';

async function run() {
  const db = new DataSource({ type: 'postgres', host: '127.0.0.1', port: 55439,
    username: 'postgres', password: 'review-local-only', database: 'lifecycle_review',
    entities: ['src/**/*.entity.ts'], synchronize: false });
  const queue = new Queue('lifecycle-review', { connection: { host: '127.0.0.1', port: 56389 } });
  await db.initialize();
  const runner = db.createQueryRunner();
  await runner.connect();
  try {
    await db.query(`CREATE TABLE users (id uuid PRIMARY KEY);
      CREATE TYPE verification_status AS ENUM ('NOT_SUBMITTED','PENDING','APPROVED','REJECTED');
      CREATE TYPE trip_status_enum AS ENUM ('DRAFT','PUBLISHED','IN_PROGRESS','COMPLETED','CANCELLED');
      CREATE TABLE trips (id uuid PRIMARY KEY, status trip_status_enum NOT NULL DEFAULT 'PUBLISHED');
      CREATE TABLE driver_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE NOT NULL REFERENCES users(id),
        bio text, experience_years integer NOT NULL DEFAULT 0, verification_status verification_status NOT NULL DEFAULT 'APPROVED',
        verified_at timestamptz, rejection_reason text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());`);
    const migration = new HardenTripLifecycle1727400000000();
    await runner.startTransaction();
    await migration.up(runner);
    await runner.commitTransaction();
    const driver = randomUUID(), other = randomUUID(), trip = randomUUID();
    await db.query('INSERT INTO users(id) VALUES ($1),($2)', [driver, other]);
    await db.query('INSERT INTO driver_profiles(user_id) VALUES ($1)', [driver]);
    await db.query("INSERT INTO trips(id,status) VALUES ($1,'EXPIRED')", [trip]);
    const violations = new DriverViolationService(db);
    const event = new TripNoShowDetectedEvent(trip, driver, [randomUUID()], [other]);
    await Promise.all([violations.handleTripNoShow(event), violations.handleTripNoShow(event)]);
    let [profile] = await db.query('SELECT * FROM driver_profiles WHERE user_id=$1', [driver]);
    assert.equal(profile.no_show_strike_count, 1);
    const events = [2, 3].map(() => new TripNoShowDetectedEvent(randomUUID(), driver, [randomUUID()], [other]));
    await Promise.all(events.map(e => violations.handleTripNoShow(e)));
    [profile] = await db.query('SELECT * FROM driver_profiles WHERE user_id=$1', [driver]);
    assert.equal(profile.no_show_strike_count, 3);
    assert.equal(profile.verification_status, 'REJECTED');
    const rollbackTrip = randomUUID();
    await assert.rejects(db.transaction(async manager => {
      await violations.recordNoShow(manager, new TripNoShowDetectedEvent(rollbackTrip, driver, [], [other]));
      throw new Error('rollback probe');
    }));
    [profile] = await db.query('SELECT * FROM driver_profiles WHERE user_id=$1', [driver]);
    assert.equal(profile.no_show_strike_count, 3);
    assert.equal((await db.query('SELECT * FROM driver_violations WHERE trip_id=$1', [rollbackTrip])).length, 0);
    await new CreateUserPushTokensTable1727300000000().up(runner);
    const notifications = new FirebaseNotificationService(db.getRepository(UserPushToken));
    await notifications.registerToken(driver, 'shared-device', 'android');
    await notifications.registerToken(other, 'shared-device', 'android');
    await notifications.unregisterToken(driver, 'shared-device');
    assert.equal((await db.query('SELECT user_id FROM user_push_tokens WHERE token=$1', ['shared-device']))[0].user_id, other);
    await notifications.unregisterToken(other, 'shared-device');
    assert.equal((await db.query('SELECT * FROM user_push_tokens')).length, 0);
    const service = new TripLifecycleSchedulerService(db, queue);
    await (service as any).scheduleTripLifecycleJobs({ id: trip, departureTime: new Date(Date.now() + 3600000) }, driver);
    assert.ok(await queue.getJob(`reminder-${trip}`));
    assert.ok(await queue.getJob(`no-show-${trip}`));
    await migration.down(runner);
    await migration.up(runner);
    assert.equal((await db.query("SELECT enumlabel FROM pg_enum WHERE enumtypid='trip_status_enum'::regtype AND enumlabel='EXPIRED'")).length, 1);
    console.log('PASS: migration up/down/up, concurrent strikes, duplicate delivery, rollback, token ownership, Redis enqueue');
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    await runner.release();
    await queue.obliterate({ force: true });
    await queue.close();
    await db.destroy();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
