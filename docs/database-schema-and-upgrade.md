# Database schema and upgrade reference

Use [database-schema.dbml](./database-schema.dbml) to diagram the verified application model. The file records its Backend commit and migration baseline. Use `src/core/database/migrations/` and the current entities to verify the application schema. Use the migration chain to upgrade existing databases and preserve integrity triggers and constraints.

The diagram covers source migrations through AddDirectBankTransfers1795161610000. The previously checked database snapshot ended at CreateSupportCaseEvidence1795161607000. The support requeue constraint, conduct ledger and bank-transfer additions were checked against the migration source. Verify the target database independently.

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
- `notifications`: event/recipient/type idempotency and exactly one booking, trip, recurring template, recurring enrollment, recurring management or support case subject. The support case FK binds the notification recipient to the case reporter.
- `driver_profiles`: `no_show_strike_count`, `suspended_until`; `trips`: cancellation metadata and EXPIRED status; `driver_violations`: unique trip/type. These come from the lifecycle migration and are already used by the no-show service.
- Active delivery persists inbox and push intents with business state, then immediately enqueues BullMQ jobs. `1793155200000-AddNotificationPushOutbox` adds `notification_push_outbox`, per-device `notification_push_devices`, and operator-audited `notification_push_replays`. This is a new schema, distinct from the retired notification_outbox. A 30-second scanner recovers missed enqueue and abandoned 120-second leases; heartbeat renewal protects active sends. Five send attempts per device/generation, a 24-hour deadline and bounded failed Redis retention apply. `1792713600000-RetireNotificationOutbox` removes notification_outbox after its pending work is handled. `1792627200000-RetireBookingRabbitTransport` may retain processed old transport tables for audit; it refuses retirement while unresolved messages remain.

The recurring/trip-change writer requires migrations `1793836800000-AddRecurringTripPublication` and `1793836801000-AddPublishedTripChanges`, after settlement and review-history migrations. Apply all pending migrations in TypeORM order, not only the latest file. These instructions do not establish that a cloud/application database has been upgraded.

## Recurring publication and published-trip revisions

- `recurring_trip_templates` persists the owner/version, weekdays/local time and server-validated reusable itinerary. `recurring_trip_batches` keeps owner/request-key fingerprints and committed trip IDs. `recurring_trip_occurrences` is unique by template/date and links the current replacement without deleting originals. `recurring_trip_attempts` preserves blocked/failed outcomes even when a later retry succeeds.
- `trips` adds positive `revision`, original departure and optional replacement link. `bookings` adds original accepted pickup. Backfill uses stored current times; historical times absent from the backup cannot be reconstructed.
- `trip_changes` retains owner-scoped idempotency, reason/explanation, before/after evidence, affected bookings, replacement references and applied tolerance. No new wallet, refund or automatic penalty tables are introduced.
- The tolerance registry default needs no seed row. The existing ADMIN-only settings writer manages overrides.
- Stop upgraded writers until both migrations are applied. Do not test these features against old tables or use schema synchronization/exported DBML to force an upgrade. Local migration/rollback, real concurrency and native/admin acceptance are separate release checks.


## Support, conduct and direct transfer additions

- `1795161608000-AllowSupportCaseRequeueEvent` adds REQUEUED to the event-kind check. Its down migration refuses removal to preserve handling history.
- `1795161609000-CreateConductDecisions` adds the append-only role ledger. Its partial unique index limits each user/role/trip to one deduction. A unique nullable self-reference links a reversal to its deduction.
- `1795161610000-AddDirectBankTransfers` adds one optional receiving account per driver and one optional destination snapshot per booking. Both have owner-as-primary-key foreign keys with cascade deletion. The destination reference is unique, and `bookings.receipt_method` accepts CASH or BANK_TRANSFER when present. There is no foreign key from a destination snapshot to the driver's editable account.
- Durable records live in PostgreSQL. Assistant session state, boarding codes and BullMQ jobs live in Redis; include them in component or sequence diagrams. See the [feature and diagram guide](feature-and-diagram-guide.md) for ERD slices and boundaries.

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
      'aggregate_version', 'title', 'body', 'created_at', 'read_at',
      'recurring_template_id', 'recurring_enrollment_id', 'recurring_management_id', 'support_case_id'))
    OR (table_name = 'driver_profiles' AND column_name IN (
      'no_show_strike_count', 'suspended_until'))
  )
ORDER BY table_name, column_name;

SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid IN (
  to_regclass('public.bookings'), to_regclass('public.booking_segments'),
  to_regclass('public.trip_legs'), to_regclass('public.notifications'),
  to_regclass('public.driver_violations'), to_regclass('public.support_cases'),
  to_regclass('public.support_case_events'), to_regclass('public.conduct_decisions'),
  to_regclass('public.driver_receiving_accounts'), to_regclass('public.booking_transfer_destinations'))
ORDER BY conrelid::regclass::text, conname;

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'support_cases'
  AND indexname IN ('support_cases_open_booking', 'support_cases_open_trip')
ORDER BY indexname;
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

## Focused local regression check

`npm run test:recurring:local` checks the two additive migrations up/down, batch idempotency/conflicts/rollback, appointment baselines, replacement/cancellation, and inbox/outbox atomicity. It uses only PostgreSQL/PostGIS at `127.0.0.1:55439`, database `routeshare_test`, with the local fixture credentials defined in the test; it never reads `.env`. Each run creates and removes its own randomly named schema. Map routing, Redis and phone delivery are stubs; native/device delivery acceptance remains separate.

## Booking chat acceptance

Set `CHAT_LOCAL_PG_PORT=55439` and run `npm test -- --runInBand booking-chat.integration.spec.ts` from Backend. Provision the disposable `routeshare_test` database on loopback using the same test credentials as the recurring regression check. The suite applies all three chat migrations in an isolated schema and checks participant authorization, duplicate retry, cursor catch-up, unread state, send closure, and independent evidence expiry.

For native acceptance, use a driver and passenger account on separate devices. Confirm a booking, open chat on both devices, and send a message in each direction. Disconnect the receiver, send additional messages, and reconnect to verify catch-up ordering and deduplication. Background the receiver, verify the generic notification and deep link, and check that a third account cannot open either user's history. Close sending via a booking lifecycle transition and verify its read window. Submit a report from history and use ADMIN to save a selected report message.

## Chat database contract

Apply the migration chain through AddEnrollmentChatSubject1794902403000 before starting chat writers. The four chat migrations are CreateBookingChat1794902400000, CreateBookingIncidentReports1794902401000, CreateBookingIncidentEvidence1794902402000 and AddEnrollmentChatSubject1794902403000.

- booking_chat_conversations has exactly one unique subject, booking_id or enrollment_id. It snapshots send_cutoff_at when sending closes. Enrollment migration backfills previously approved registrations still within their read window.
- booking_chat_messages stores participant text or a system milestone, ordered by a bigint identity position. Sender/request uniqueness handles retries. expires_at is fixed when the message is accepted. The sender/time index supports account rate checks.
- booking_chat_read_positions holds a monotonic position per conversation/account.
- booking_incident_reports has exactly one booking or enrollment subject and deduplicates reporter/client request IDs.
- booking_incident_evidence stores selected ADMIN copies independently of the original message and expires 30 days after capture.
- Rollback of enrollment subjects refuses populated enrollment conversations or reports. Preserve data before rolling back. Use the TypeORM migration commands above for existing databases.

Use these read-only checks after upgrading:

~~~sql
SELECT name FROM migrations
WHERE timestamp BETWEEN 1794902400000 AND 1794902403000
ORDER BY timestamp;

SELECT table_name, column_name, is_nullable
FROM information_schema.columns
WHERE table_schema = current_schema()
  AND table_name IN (
    'booking_chat_conversations', 'booking_chat_messages',
    'booking_chat_read_positions', 'booking_incident_reports',
    'booking_incident_evidence'
  )
ORDER BY table_name, ordinal_position;
~~~

The master-context DBML mirrors these structures for diagrams. The executable upgrade scripts remain the TypeORM migrations. Native two-device acceptance remains a release check.

## Chat push delivery upgrade

Apply AddChatPushDelivery1795075200000 before starting upgraded chat senders and workers. It adds chat_push_deliveries with one row per message/token, frozen token fingerprint, recipient, delivery state, bounded attempts, retry time, expiry and fenced lease. Chat messages create no notifications inbox row.

Coordinate the upgrade with old writers/workers stopped. The migration transfers still-pending legacy chat device sends into the dedicated table and removes legacy participant-chat notifications and their dependent outbox records. Booking/trip lifecycle notices retain their existing storage. Provider acceptance remains distinct from device presentation. Message cleanup cascades dedicated chat delivery rows after message expiry.

Native acceptance must cover chat in focus, another foreground screen, Home, ordinary termination, delayed push after returning to foreground, denied permission, account switching and socket/FCM arrival in either order.
