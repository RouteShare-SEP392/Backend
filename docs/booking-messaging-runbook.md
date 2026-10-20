# Booking messaging operations

## Scope

The API and worker share one codebase. The API can persist a booking transition and its outbox event without connecting to RabbitMQ. Existing non-booking event handlers and BullMQ remain unchanged. This release supplies messaging infrastructure; real booking commands and expiry scanning require the separately reviewed route/booking design.

## Local development broker

From `Backend`, run `docker compose -p routeshare-messaging -f docker-compose.messaging.yml up -d --wait`. This starts the project's RabbitMQ broker only. AMQP is at `127.0.0.1:5689`; Management is at http://localhost:15639. Default local credentials are `routeshare/routeshare-dev` with vhost `routeshare`. Set `RABBITMQ_USER` and `RABBITMQ_PASSWORD` before Compose if you change them; set `AMQP_URL` to match. These defaults bind to localhost and are for development, not external deployment.

Use the application's configured PostgreSQL database (`DB_*`) for API, migrations, and worker. The broker volume persists across restarts; stop only this project with `docker compose -p routeshare-messaging -f docker-compose.messaging.yml stop`.

## Isolated messaging tests

Integration tests are opt-in and require an independently provisioned, disposable PostgreSQL database named `routeshare_messaging_test` on localhost:55439 and an isolated RabbitMQ vhost `booking` on localhost:5690. Set `MESSAGING_TEST_DB_URL` and `MESSAGING_TEST_AMQP_URL` explicitly before `npm run test:messaging`. The tests reject other hosts/ports and reset the test database's public schema. No test infrastructure is started by the project Compose file; do not point these variables at development or Azure resources.

## Build and runtime

Run `npm run build`; existing API entry is `dist/main.js`, worker is `dist/worker.js`. Apply TypeORM migrations against the configured application database before starting the inbox or worker. Existing base migrations create users/user_push_tokens; the messaging migration creates only its own tables.

API uses existing DB/JWT configuration and does not require AMQP_URL. Worker needs DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD, DB_DATABASE, DB_SSL, AMQP_URL and optional AMQP_PREFETCH (1..100, default 10). Start `npm run start:worker`. Worker opens no GraphQL listener and does not start legacy lifecycle BullMQ consumers. A broker outage triggers reconnect/backoff while API commits can continue. Firebase credentials use existing FIREBASE_CREDENTIALS_PATH. Booking push uses the existing Firebase service after the in-app notification commits; Firebase failure is logged and does not roll back the stored notification.

Remote broker connections require amqps. Restrict the vhost and management network; provision scoped publisher/consumer/operator accounts before nonlocal deployment. Keep broker credentials and ADMIN JWT out of shell history, source, logs and screenshots. A one-node quorum queue is not high availability and cannot survive permanent node/volume loss.

## Notification delivery

Events: booking.requested, booking.confirmed, booking.rejected, booking.cancelled, booking.expired. They carry stable eventId, correlationId and aggregateVersion. Only real booking services may generate authoritative transitions; the consumer does not change booking state.

The notification transaction inserts message_receipts and notifications. Uniqueness prevents duplicate inbox entries. After commit, a newly inserted notification triggers a generic push through the existing FirebaseNotificationService. Event redelivery with an existing receipt does not trigger another push. Push is best effort: a process crash between commit and Firebase, or a Firebase failure, can leave the in-app notification without a phone alert. No per-device delivery history or independent push retry is retained. The visible push carries only a notification ID; application detail requires an authenticated inbox read.

GraphQL `myNotifications(first: Int = 20, after: String)` and `markNotificationRead(id: ID!)` derive ownership from JWT. Pagination preserves database timestamp precision. No public replay API is provided.

## Retry and DLQ

Work queue: booking.notifications.v1. It has .retry.10000, .retry.60000, .retry.300000 queues and a .dlq. Retry queue TTL forwards via at-least-once quorum dead lettering with reject-publish overflow. Do not change to drop-head or at-most-once forwarding: that can discard pending messages during target outages.

Initial handling plus three transient retries, then DLQ. Permanent schema errors go directly to DLQ. Source ACK follows successful durable handoff; failed handoff closes/reconnects the consumer channel, recovering its unacknowledged delivery. Inspect .dlq and fix the root cause before replay. Never automatically expire or purge unresolved DLQ evidence.

When a retry destination itself disappears, broker forwarding recovery is distinct from application retry delays. RabbitMQ 4.2.5 uses a 180000ms dead_letter_worker_publisher_confirm_timeout by default. The forwarding acceptance test allows this recovery period; it does not shorten production retry tiers or claim immediate forwarding after route restoration.

Set MESSAGING_ADMIN_JWT to a short-lived valid access token for an ADMIN user in the configured database. With JWT_SECRET and broker/DB configuration loaded, run:

`npm run messaging:replay -- booking.notifications.v1.dlq EVENT_UUID "Root cause fixed" 100`

The CLI verifies JWT signature/expiry and current database role. It scans at most 100 messages, preserves eventId, resets the retry attempt for this replay, confirms publication, then ACKs the source. Unmatched inspected messages are requeued. A bounded scan can return NOT_FOUND even if a deeper message exists; inspect queue order and repeat deliberately. Pending message_replays records indicate interrupted/ambiguous replay: inspect source/work queues and repeat for the same event. Consumer deduplication keeps repeated replay from creating duplicate in-app notifications.

## Evidence and troubleshooting

- Unit tests: `npm test -- --runInBand`.
- Local integration: `npm run test:messaging`.
- Outbox diagnostics: count unpublished outbox rows and age of oldest created_at; worker logs this every 30 processing ticks. Inspect next_attempt_at/attempts/last_error when stalled.
- Management UI: monitor Ready, Unacked, Consumers, retry queue depth and terminal DLQ depth. AMQP checkQueue alone does not expose Unacked; do not equate Ready with total outstanding work.
- Broker unavailable: API may commit outbox records; after restart, verify published_at eventually fills and eventId stays unchanged.
- Publisher crash after broker acceptance: lease eventually expires; redelivery must create one notification. Never mark a row sent on confirm if mandatory routing returned it.
- A missing Firebase configuration or failed push does not remove the stored notification; inspect worker logs for the phone-alert failure.

## Data model implementation notes

Persistence services use parameterized PostgreSQL statements and caller-supplied TypeORM EntityManager transactions. The messaging migration owns outbox_events, message_receipts, notifications, and message_replays; these tables are not synchronized through ORM entities. Lease claims, SKIP LOCKED and transaction deduplication remain explicit.

No commit or merge is implied by this runbook. Operational changes must use actual environment configuration and approved credentials.

Publisher wiring: `MessagingPublisherModule` binds `MESSAGE_PUBLISHER` to `RabbitMqPublisherAdapter`. The worker injects this publisher and binds/unbinds its active confirm channel through `RabbitPublisherChannel` on connection/reconnection/shutdown. `OutboxRelay` uses the event publisher interface; retry and replay use the byte-capable message publisher interface. API business services append to the outbox in their transaction instead of calling the broker.
