# Database schema and upgrade reference

The DBML in section 4 of `ROUTESHARE_MASTER_CONTEXT.md` is a design diagram, including future modules. Do not execute exported DBML SQL against an existing database or treat it as the deployed schema. The implementation source is `src/core/database/migrations/` plus the current entities; migrations also install integrity triggers and constraints that diagrams cannot reproduce.

## Upgrade an existing database or restored backup

1. Back up the current database and confirm the intended Backend `.env` target without publishing credentials.
2. From the Backend directory, inspect pending migrations:

   ```powershell
   npm run typeorm -- migration:show -d src/core/database/data-source.ts
   ```

3. If the restored database includes its original TypeORM migration history and matches that baseline, apply pending migrations:

   ```powershell
   npm run migration:run
   ```

4. Stop old-version business writers/workers during the coordinated upgrade; do not mix their direct push path with upgraded workers. Apply migrations before starting upgraded writers. Run migration:show again and the read-only checks below. Restart the API so BullMQ workers and recovery register.

If migration history is missing, tables were manually recreated from DBML, or a migration reports incompatible legacy data, stop and reconcile the baseline first. Do not insert fake migration-history rows, enable synchronize, or drop tables to force the upgrade. Existing migrations assume the original base schema, including users; this chain is not a complete bootstrap for a blank PostgreSQL database.

Restoring an old backup restores its old business data too, including booking statuses and driver strikes/suspensions. Schema migrations do not restore newer records or automatically forgive penalties. Recovery can process overdue PUBLISHED trips after the API restarts.

## Current implemented booking/inbox contract

- `trip_legs` and `booking_segments`: fixed published legs and partial passenger intervals; preserve same-trip composite keys, ordered fractions and integrity triggers from `1792454400000-CreateBookingFoundation`.
- `bookings`: `client_request_id`, `request_fingerprint`, `transition_version` and unique `(passenger_id,client_request_id)` from `1792540800000-BookingCommandsAndNotificationOutbox`. The historical migration name does not mean the outbox remains active.
- `bookings`: nullable `rejection_reason_code varchar(32)` and `driver_rejection_explanation varchar(200)` from `1792886400000-AddBookingRejectionDetails`; reasons are DRIVER_DECLINED/SEATS_UNAVAILABLE or NULL.
- `notifications`: event/recipient/type idempotency, title/body and optional booking or trip subject. `1792800000000-AddTripNotifications` makes booking_id nullable, adds trip_id and enforces exactly one subject with `notifications_subject_check`.
- `driver_profiles`: `no_show_strike_count`, `suspended_until`; `trips`: cancellation metadata and EXPIRED status; `driver_violations`: unique trip/type. These come from the lifecycle migration and are already used by the no-show service.
- Active delivery persists inbox and push intents with business state, then immediately enqueues BullMQ jobs. `1793155200000-AddNotificationPushOutbox` adds `notification_push_outbox`, per-device `notification_push_devices`, and operator-audited `notification_push_replays`. This is a new schema, distinct from the retired notification_outbox. A 30-second scanner recovers missed enqueue and abandoned 120-second leases; heartbeat renewal protects active sends. Five send attempts per device/generation, a 24-hour deadline and bounded failed Redis retention apply. `1792713600000-RetireNotificationOutbox` removes notification_outbox after its pending work is handled. `1792627200000-RetireBookingRabbitTransport` may retain processed old transport tables for audit; it refuses retirement while unresolved messages remain.

The latest migration currently in this reference is `1793155200000-AddNotificationPushOutbox`, after the active-trip and journey migrations. Apply all pending migrations in TypeORM order, not only this last file.

## Read-only verification

Run after a successful upgrade; these queries do not modify records.

```sql
SELECT timestamp, name FROM migrations ORDER BY timestamp;

SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'bookings' AND column_name IN (
      'client_request_id', 'request_fingerprint', 'transition_version',
      'rejection_reason_code', 'driver_rejection_explanation'))
    OR (table_name = 'notifications' AND column_name IN (
      'event_id', 'recipient_id', 'notification_type', 'booking_id', 'trip_id',
      'aggregate_version', 'title', 'body', 'created_at', 'read_at'))
    OR (table_name = 'driver_profiles' AND column_name IN (
      'no_show_strike_count', 'suspended_until'))
  )
ORDER BY table_name, column_name;

SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid IN (
  to_regclass('public.bookings'), to_regclass('public.booking_segments'),
  to_regclass('public.trip_legs'), to_regclass('public.notifications'),
  to_regclass('public.driver_violations'))
ORDER BY conrelid::regclass::text, conname;
```

The notifications subject constraint, booking request uniqueness, interval constraints and trip/type violation uniqueness must remain present. `notification_outbox` must not be recreated for the current BullMQ path. A fresh production schema snapshot should come from the verified database (schema-only pg_dump), not a manual export of the future design diagram.

## Push outbox operations

Provider acceptance is not phone delivery or reading. Normal enqueue happens immediately after commit; the 30-second timer is recovery only. The API hosts the worker; no extra process is required. The legacy booking queue adapter and its obsolete tests are removed; only notification-push remains registered. Inspect/reconcile old queue work before deploying this cleanup; the local inspection on 26/10/2026 found zero waiting/active/delayed/paused/prioritized jobs and one failed job, which was preserved without modification. Use the previous version for an intentional retry/reconciliation rather than deleting or automatically replaying it. Historical inbox rows are not bulk re-sent. New device registrations after the intent are excluded; app focus recovers inbox state.

```sql
SELECT state, count(*), min(created_at) AS oldest FROM notification_push_outbox GROUP BY state;
SELECT o.notification_id,o.state,d.state AS device_state,d.attempts,d.last_error_code
FROM notification_push_outbox o LEFT JOIN notification_push_devices d USING(notification_id)
WHERE o.state='FAILED' ORDER BY o.updated_at DESC LIMIT 100;
SELECT notification_id,generation,actor_id,reason,created_at FROM notification_push_replays ORDER BY created_at DESC LIMIT 100;
```

Use `NotificationPushOutboxService.replayFailed` only from an authenticated admin operation; it verifies the persisted ADMIN role, requires a reason, preserves device outcome history in replay audit, and reopens failed devices only within the original send deadline. It is intentionally not exposed as a public GraphQL mutation or admin UI. Down migration refuses populated outbox tables to protect delivery history.

Isolated integration checks: provision disposable PostgreSQL database `outbox_check` and Redis on loopback, set `OUTBOX_LOCAL_PG_PORT` and `OUTBOX_LOCAL_REDIS_PORT`, then run `npm test -- --runInBand notification-push.integration.spec.ts`. The test uses a unique temporary schema and its own Redis queue. No application `.env` database is loaded. Without those explicit variables, the integration suite is skipped.
