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

4. Run migration:show again and the read-only checks below. Restart the API so BullMQ workers and recovery register.

If migration history is missing, tables were manually recreated from DBML, or a migration reports incompatible legacy data, stop and reconcile the baseline first. Do not insert fake migration-history rows, enable synchronize, or drop tables to force the upgrade. Existing migrations assume the original base schema, including users; this chain is not a complete bootstrap for a blank PostgreSQL database.

Restoring an old backup restores its old business data too, including booking statuses and driver strikes/suspensions. Schema migrations do not restore newer records or automatically forgive penalties. Recovery can process overdue PUBLISHED trips after the API restarts.

## Current implemented booking/inbox contract

- `trip_legs` and `booking_segments`: fixed published legs and partial passenger intervals; preserve same-trip composite keys, ordered fractions and integrity triggers from `1792454400000-CreateBookingFoundation`.
- `bookings`: `client_request_id`, `request_fingerprint`, `transition_version` and unique `(passenger_id,client_request_id)` from `1792540800000-BookingCommandsAndNotificationOutbox`. The historical migration name does not mean the outbox remains active.
- `bookings`: nullable `rejection_reason_code varchar(32)` and `driver_rejection_explanation varchar(200)` from `1792886400000-AddBookingRejectionDetails`; reasons are DRIVER_DECLINED/SEATS_UNAVAILABLE or NULL.
- `notifications`: event/recipient/type idempotency, title/body and optional booking or trip subject. `1792800000000-AddTripNotifications` makes booking_id nullable, adds trip_id and enforces exactly one subject with `notifications_subject_check`.
- `driver_profiles`: `no_show_strike_count`, `suspended_until`; `trips`: cancellation metadata and EXPIRED status; `driver_violations`: unique trip/type. These come from the lifecycle migration and are already used by the no-show service.
- Active delivery is BullMQ/Redis plus durable notifications. `1792713600000-RetireNotificationOutbox` removes notification_outbox after its pending work is handled. `1792627200000-RetireBookingRabbitTransport` may retain processed old transport tables for audit; it refuses retirement while unresolved messages remain.

The latest migration currently in this reference is `1792886400000-AddBookingRejectionDetails`. Apply all pending migrations in TypeORM order, not only this last file.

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
