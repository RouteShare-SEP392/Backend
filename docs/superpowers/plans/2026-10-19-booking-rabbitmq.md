# Booking RabbitMQ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task, inline. Steps use checkbox (`- [ ]`) syntax for tracking. Do not spawn subagents or commit without explicit authorization.

**Goal:** Deliver recoverable booking-event notification processing with persisted notifications, RabbitMQ retries/DLQs, and controlled replay.

**Architecture:** Business services append events with their transaction manager. An outbox relay publishes to RabbitMQ; separate consumers persist notifications and deliver push. API and worker use the same codebase; existing unrelated in-memory events and BullMQ jobs remain unchanged.

**Tech Stack:** NestJS, TypeScript, TypeORM, PostgreSQL/PostGIS, RabbitMQ AMQP 0-9-1, amqplib, Jest; existing Firebase Admin SDK.

**Spec:** [Booking messaging design](../specs/2026-10-19-booking-rabbitmq-design.md)

## Global Constraints

- Retry delays are 10, 60, and 300 seconds, after the initial attempt; terminal failures enter the consumer's DLQ.
- Event schemaVersion=1; eventId and payload remain stable across publication retries and replay.
- Only CONFIRMED bookings reserve seats. Manual PENDING requests expire at passenger planned pickup time.
- Booking confirmation/expiry lock trip before booking and check database time after locking. Database transaction effects precede ACK.
- Vietnamese user-facing copy; JWT-derived ownership; no tokens, GPS, KYC content, or raw provider errors in events/logs.
- One RabbitMQ node with durable volume; no high-availability or exactly-once-push claim.
- All integration tests use disposable local databases/broker, never the configured Azure database.
- Keep module services and unit tests in services/, queue processors in queues/; infrastructure belongs under core/.
- No commits, pushes, branch integration, dependency installation, or infrastructure startup until implementation is authorized. Preserve unrelated changes.

## Review Focus

- Broker accepts but publisher crashes: stable event identity and consumer transaction deduplication prevent duplicate database effects (Tasks 2-3).
- Token changes accounts during queued delivery: revalidate ownership and omit former-owner content (Task 4; residual check/send race must be documented).
- Retry/DLQ handoff fails: original delivery remains recoverable and unacknowledged (Task 5).
- Events arrive out of order: timeline reflects versions; consumers never rewrite booking state (Task 3).
- Approval crosses the expiry deadline while waiting for locks: database time is checked after acquiring locks, and expiry commits before returning an error (Task 7 dependency gate).

## Delivery boundary and dependencies

Tasks 1-6 produce working messaging infrastructure. They do not create a passenger booking API. Task 7 integrates real booking only after a separately reviewed booking/route contract provides the prerequisites below. This dependency comes from the approved spec; do not fabricate stops, implement a stop-only product restriction, or call messaging completion booking completion.

No implementation plan for unresolved along-route geometry/reservation modeling is included here. Implementation can execute Tasks 1-6 independently while booking design is resolved. No authorization is required to continue preparing documentation.

## File structure

Paths below are relative to Backend/ unless stated otherwise. Test files live beside their owning service; local integration files live under test/messaging/.

- core/messaging/contracts/: generic versioned envelope validation and routing names.
- modules/bookings/enums/booking-status.enum.ts: shared booking status enum.
- modules/bookings/events/: booking event-name constants, payload contract validation, and contract tests; the event-to-status map is private.
- core/messaging/entities/: OutboxEvent, MessageReceipt, MessageReplay entities and indexes.
- core/messaging/services/: transactional writer, leased relay, topology, retry/replay services.
- core/messaging/interfaces/ and constants/: publisher contracts and MESSAGE_PUBLISHER DI token.
- core/messaging/adapters/: RabbitMQ publisher adapter and worker-managed channel binding.
- core/messaging/messaging-publisher.module.ts: binds MESSAGE_PUBLISHER to RabbitMqPublisherAdapter for the worker.
- core/messaging/queues/: relay poller, delivery dispatcher, consumer lifecycle.
- modules/notifications/entities/: Notification and PushDelivery; retain existing UserPushToken.
- modules/notifications/services/: durable notification handler, owner-scoped inbox, per-device push delivery.
- modules/notifications/queues/: booking notification and push consumers.
- worker.ts and worker.module.ts: worker-only composition; retain existing main.ts as API entry.
- core/database/migrations/: messaging and notification tables, explicit registration in data-source.ts if required by current configuration.
- test/messaging/: isolated infrastructure fixture, integration configuration and reliability scenarios.
- docker-compose.messaging.yml: local development RabbitMQ.
- scripts/replay-booking-message.ts: operator replay.

## Task 1: Durable contracts, schema, and role-specific configuration

**Files:**
- Create core/messaging/contracts/{event-envelope.ts,messaging.constants.ts}.
- Create modules/bookings/enums/booking-status.enum.ts and modules/bookings/events/{booking-event.constants.ts,booking-event.contract.ts,booking-event.contract.spec.ts}.
- Create core/messaging/entities/{outbox-event.entity.ts,message-receipt.entity.ts,message-replay.entity.ts}.
- Create modules/notifications/entities/{notification.entity.ts,push-delivery.entity.ts}.
- Create core/database/migrations/1792368000000-CreateBookingMessaging.ts.
- Create core/messaging/services/messaging-config.service.ts and messaging-config.service.spec.ts.
- Create test/messaging/{jest.config.json,local-fixture.ts,schema.integration-spec.ts}.
- Modify core/database/data-source.ts, core/config/env.validation.ts, .env.example, package.json, package-lock.json.
- Create docker-compose.messaging.yml for the development broker; opt-in integration tests require independently provisioned disposable local resources.

**Interfaces:**
- Produces BookingEventEnvelope: eventId, eventName, schemaVersion:1, aggregateId, aggregateVersion, occurredAt, correlationId, payload.
- Produces parseBookingEvent(input: unknown): BookingEventEnvelope; rejects unknown versions and mismatched status/event pairs.
- Produces configuration for AMQP URL/vhost, role, prefetch, relay cadence/batch/lease; secrets never enter logs.
- Envelope payload uses tripId, passengerId, driverId, actorId, status, bookingCode. System expiry uses actorId:null and actorType:SYSTEM; authenticated commands use actorType:USER.

- [ ] Write schema.integration-spec.ts: duplicate receipt key and notification identity reject duplicates; transaction rollback persists no rows; migration up/down works against isolated PostgreSQL.
- [ ] Write messaging-config.service.spec.ts and contract tests: version 2 rejects; API starts without broker credentials, worker rejects missing credentials; zero/negative prefetch rejects; system expiry accepts null actor only for SYSTEM.
- [ ] Run `node node_modules/jest/bin/jest.js --runInBand --runTestsByPath src/core/messaging/services/messaging-config.service.spec.ts`; expect missing implementation failure.
- [ ] Implement contracts and migrations with spec fields/unique constraints. UUID IDs, timestamptz timestamps, JSONB envelope, indexed eligible outbox rows. Push delivery states: PENDING, SENT, SKIPPED_INVALID, SKIPPED_OWNERSHIP, SKIPPED_MISSING. No booking foreign key until real booking schema is integrated.
- [ ] Add amqplib and its TypeScript definitions; pin a currently supported RabbitMQ image patch after checking official documentation. Use quorum retry queues with at-least-once dead-letter strategy and reject-publish overflow; verify supported broker settings. Ports bind locally, credentials come from environment, durable named volume is explicit.
- [ ] Create test fixture requiring a dedicated local URL and test database name, rejecting nonlocal hosts. Add `test:messaging` invoking Jest with test/messaging/jest.config.json. Run `npm run test:messaging -- --runInBand schema`; expect migration/constraint tests pass. No execution against .env Azure configuration.

## Task 2: Transactional outbox and confirmed publishing

**Files:**
- Create core/messaging/services/{outbox-writer.service.ts,outbox-relay.service.ts,rabbit-topology.service.ts}, with matching .spec.ts files.
- Create core/messaging/queues/outbox-poller.ts.
- Create test/messaging/outbox.integration-spec.ts.

**Interfaces:**
- OutboxWriter.append(manager: EntityManager, envelope: EventEnvelope): Promise<void>.
- EventPublisher.publish(exchange: string, routingKey: string, envelope: EventEnvelope, headers: DeliveryHeaders): Promise<void>; resolves only after confirm and route acceptance.
- OutboxRelay.flushBatch(workerId: string): Promise<number>; defaults: batch 50, lease 30 seconds, poll 1 second. Fenced updates require matching leaseOwner; expired leases can be reclaimed.
- EventEnvelope includes booking events and notification.push_requested; DeliveryHeaders carries retryAttempt and optional replayId outside the immutable envelope.

- [ ] Write outbox integration assertions: rollback leaves no outbox row; two relay workers do not own one live lease; broker outage leaves publishedAt null; acceptance followed by simulated crash republishes the identical eventId; stale lease owner cannot mark a reclaimed row published.
- [ ] Run `npm run test:messaging -- --runInBand outbox`; expect missing services failure.
- [ ] Implement append using supplied manager only. Claim with SKIP LOCKED; publish outside claim transaction. Back off failed publication at min(300 seconds, 2^attempt seconds), retaining the row and error category. Handle confirm nack, timeout, and mandatory return as failure.
- [ ] Write publisher unit test: an unroutable returned message followed by confirm still rejects; relay does not set publishedAt. Late confirms cannot complete a different publication.
- [ ] Run relevant unit tests and `npm run test:messaging -- --runInBand outbox`; expect all pass, including broker restart with persistent volume.

## Task 3: Idempotent in-app notifications and owner-scoped inbox

**Files:**
- Create modules/notifications/services/{booking-notification.service.ts,notification-inbox.service.ts} and matching .spec.ts files.
- Create modules/notifications/queues/booking-notification.consumer.ts.
- Create modules/notifications/dto/{notification-page.dto.ts,notification.dto.ts}.
- Modify modules/notifications/notifications.resolver.ts and notifications.module.ts.
- Create test/messaging/notification.integration-spec.ts.

**Interfaces:**
- BookingNotificationService.handle(event: BookingEventEnvelope): Promise<void>.
- NotificationInbox.list(userId: string, first: number, after?: string): Promise<NotificationPage>; first 1..100; stable createdAt/id cursor.
- NotificationInbox.markRead(userId: string, notificationId: string): Promise<Notification>; repeated calls retain first readAt.
- PushRequest payload: notificationId; eventId deterministically derived from source event, recipient and notification type (UUID v5 with a constant namespace).
- GraphQL myNotifications and markNotificationRead derive user ID exclusively from CurrentUser.

- [ ] Write tests: all five booking events route to the approved recipient; automatic confirmation does not generate requested notification; cancelled event notifies the other stakeholder; expired event notifies passenger.
- [ ] Write integration assertions: concurrent duplicates create exactly one receipt, one notification and one push-request outbox row; fault after receipt insert rolls back all effects; receipt is keyed by consumerName/eventId; stale transition event does not mutate booking state.
- [ ] Run `npm run test:messaging -- --runInBand notification`; expect missing handler failure.
- [ ] Implement handler transaction, deterministic Vietnamese templates, notifications identity constraint, and push outbox insertion. ACK belongs to the delivery wrapper only after handle resolves. Add owner-scoped list/read APIs with existing JWT guard, error masking and pagination conventions.
- [ ] Test cross-user markRead rejection, cursor stability for equal timestamps, invalid first/cursor, and duplicate markRead idempotency. Run matching service/resolver unit tests and notification integration tests; expect pass.

## Task 4: Durable push delivery per device

**Files:**
- Create modules/notifications/services/push-delivery.service.ts and push-delivery.service.spec.ts.
- Create modules/notifications/queues/push-notification.consumer.ts.
- Modify modules/notifications/services/firebase-notification.service.ts and its .spec.ts to expose per-token outcomes without breaking existing sendToUsers behavior.
- Create test/messaging/push.integration-spec.ts.

**Interfaces:**
- PushDeliveryService.handle(request: PushRequestEnvelope): Promise<void>.
- FirebaseNotificationService.sendToTokens(tokens: string[], payload: PushNotificationPayload): Promise<PushTokenResult[]>; each result maps its input token to success, invalid, or transient. Existing sendToUsers remains available to unrelated listeners.
- Claim unfinished per-device targets with expiring leases; never hold database locks during FCM calls. Unique (notificationId,deviceTokenId) snapshot is created once per request.

- [ ] Write tests: two tokens, one success and one timeout, retries only timeout; invalid token removed and terminal; no tokens completes; 501 tokens split into at most 500 per call; later batch failure does not resend earlier successes.
- [ ] Add tests for token reassignment/deletion before retry, concurrent duplicate delivery, expired delivery lease, and crash after provider success before persistence. Assert former-owner delivery skipped when reassignment is visible at the ownership check; document unavoidable external check/send race and duplicate-push window.
- [ ] Run push service unit test; expect failure before implementation.
- [ ] Implement durable target snapshot, fenced lease claims, owner revalidation immediately before send, per-device terminal persistence and sanitized errors. Only mark the push request processed when all targets terminate; transient targets make processing retryable. Database receipt alone must not suppress unfinished push work.
- [ ] Run `npm run test:messaging -- --runInBand push` and Firebase unit tests; expect pass. Preserve atomic token reassignment and owner-scoped unregister semantics.

## Task 5: Retry, DLQ, and audited replay

**Files:**
- Create core/messaging/services/{delivery-policy.service.ts,message-replay.service.ts} and matching .spec.ts files.
- Create core/messaging/queues/delivery-dispatcher.ts.
- Create scripts/replay-booking-message.ts.
- Create test/messaging/{retry.integration-spec.ts,replay.integration-spec.ts}.

**Interfaces:**
- DeliveryDispatcher.handle(delivery: AmqpDelivery, handler: (event: EventEnvelope) => Promise<void>): Promise<void>.
- DeliveryPolicy.classify(error: unknown): PERMANENT | TRANSIENT; delays [10000,60000,300000] ms.
- MessageReplay.replay(input: {sourceQueue:string; eventId:string; operatorId:string; reason:string; limit:number}): Promise<ReplayResult>; limit 1..100; allowlisted DLQs only. CLI obtains operator identity through an authenticated admin credential, not a freely supplied user ID.

- [ ] Write tests: invalid schema/version DLQ immediately; attempt 0/1/2 retries 10/60/300 seconds; attempt 3 DLQs; eventId/envelope unchanged; failed handoff never ACKs original.
- [ ] Run `npm run test:messaging -- --runInBand retry replay`; expect missing implementation failure.
- [ ] Implement durable retry queues per consumer/delay with explicit routing back to work queues, terminal DLQs without expiry, and publish-confirm-before-ACK. Reconnection recovers unfinished originals. Test pinned broker at-least-once TTL forwarding with target unavailable; message remains recoverable.
- [ ] Implement bounded DLQ scan: unmatched deliveries are requeued without loss, not looked up as random-access queue records. Persist replay intent, republish matching message with same eventId plus replayId/reset retryAttempt, then ACK source and record outcome. Restrict CLI to authenticated ADMIN operators; reason required; no general publish endpoint.
- [ ] Test unauthorized replay rejection, repeated replay, crash after republish before source ACK, and incomplete replay recovery. Completed notification and successful push targets remain deduplicated.
- [ ] Run policy unit tests and focused retry/replay integration tests against isolated local resources. Broker retry timing and forwarding behavior require verification before release; production defaults must not be shortened for tests.

## Task 6: Separate runtime and observability

**Files:**
- Create core/messaging/{messaging.module.ts,messaging-worker.module.ts}.
- Create worker.ts and worker.module.ts.
- Modify app.module.ts, package.json, .env.example and README.md.
- Create core/messaging/services/messaging-health.service.ts and .spec.ts.
- Create docs/booking-messaging-runbook.md.

**Interfaces:**
- API imports messaging persistence only; worker imports relay, consumers and a scheduler without API GraphQL bootstrap or duplicate legacy BullMQ consumers.
- MessagingHealth.snapshot(): Promise<{ready:boolean; oldestOutboxAgeSeconds:number; pendingOutbox:number; retryCount:number; dlqCount:number}>; expose via existing health/metrics infrastructure if present, otherwise a worker-local diagnostics command.
- Proposed scripts: start:worker uses compiled worker.js; messaging:replay uses a dedicated CLI entry point.

- [ ] Implement role-specific module composition and monitoring: outbox backlog/age, ready/unacked queues, retries, DLQs, consumer state and per-device failures. Log eventId/correlationId/bookingId/attempt with sanitized errors. Keep Management and AMQP locally bound in development; document TLS and least-privilege production setup.
- [ ] Run `npm run build` and focused event/lifecycle/notification tests. Run opt-in messaging integration only against guarded disposable local resources; report single-node loss and external-push limitations. Update implementation status in master contexts only to reflect demonstrated behavior.

## Task 7: Real booking integration — prerequisite gate

**Dependency:** A separately approved booking/route implementation supplies Booking, BookingSegment, TripLeg, versioned transition rules, pickup timestamp derivation, and leg capacity checks. The schema currently does not settle how passenger-selected along-route points split legs. Do not start this task until that contract is reviewed and its concrete files exist; expand this task with those verified paths before execution.

**Messaging-owned files:**
- Create modules/bookings/services/booking-event-writer.service.ts and .spec.ts.
- Create modules/bookings/services/booking-expiry.service.ts and .spec.ts.
- Create modules/bookings/queues/booking-expiry.scanner.ts.
- Create test/messaging/booking-boundary.integration-spec.ts.

**Required integration interfaces (to be implemented by the separate booking work):**
- Booking command transactions expose their EntityManager and committed transition data to BookingEventWriter.append(manager, transition): Promise<void>; the writer does not open another transaction or call the broker.
- BookingExpiry.expireDue(limit: number): Promise<number>; cadence 30 seconds, batch 50, per-booking trip-then-booking lock order. It calls the same transition operation used by overdue confirmation.
- Existing command resolvers derive caller ownership from JWT. Business clock checks use PostgreSQL clock_timestamp() after locks, not transaction-start now(). Overdue confirmation commits EXPIRED/outbox before returning its Vietnamese error.

- [ ] Review the separate route/booking contract and replace this dependency gate with exact existing command/entity/migration paths. If unavailable, report Tasks 1-6 complete and real booking integration pending; do not mark the whole booking flow complete.
- [ ] Write local integration assertions: failed capacity check/rollback creates no event; competing confirmations for the final overlapping seat have one winner; PENDING consumes no seats; unauthorized approval/cancellation fails; repeated successful commands create one transition event.
- [ ] Write expiry assertions: pickup later than departure uses pickup deadline; exact equality rejects confirmation; lock-wait crosses deadline; expire and approve race yields one legal transition; delayed/repeated/restart scans create one expired event; CONFIRMED never expires through this path.
- [ ] Run `npm run test:messaging -- --runInBand booking-boundary`; expect tests fail until real command hooks and expiry service are integrated.
- [ ] Integrate OutboxWriter with real transaction managers and persisted monotonic aggregate versions, then wire bounded expiry scanning to worker. No broker calls under business locks; no event generated for unchanged state.
- [ ] Run boundary integration tests plus the matching/capacity/state/authorization checks owned by the booking feature. Only then demonstrate the full real request/confirm/reject/cancel/expire-to-notification slice.

## Review and execution handoff

Self-review mapping: every messaging acceptance scenario in the spec is covered by Tasks 1-6. Capacity, authorization of booking commands, and expiry scenarios require Task 7 and the separate booking design. The plan deliberately exposes this prerequisite instead of inventing a route model. Data interfaces, delay values, and deduplication keys are shared across tasks; push completion is distinct from notification receipt completion.

Review this written plan before implementation. Execution method remains inline with superpowers:executing-plans. Task completion does not authorize commits; prepare reviewable changes and report focused verification results.
