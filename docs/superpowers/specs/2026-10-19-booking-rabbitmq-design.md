# Booking events with RabbitMQ

## Purpose and scope

Use RabbitMQ as an explicit capstone engineering objective: demonstrate recoverable delivery, idempotent processing, bounded retries, dead-letter inspection, and controlled replay. Keep one NestJS modular-monolith codebase with separate API and worker entry points.

The first vertical slice covers booking request, confirmation, rejection, cancellation, pending-request expiry, persisted in-app notifications, and push delivery. Payment, actual boarding, fare finalization, migration of other domain events, and replacement of BullMQ are excluded. Redis retains OTP/cache responsibilities; BullMQ retains its existing scheduling responsibilities.

This document specifies the messaging subsystem and booking integration boundary. It does not resolve passenger-selected along-route points or segment construction. The complete passenger booking API depends on a separately reviewed route/segment contract; a messaging demonstration must not be presented as completion of that business flow.

## Existing architecture and alternatives

The current IEventBus dispatches through an in-memory EventEmitter adapter. Lifecycle expiry publishes after commit and supports job retries, but there is no durable outbox. Booking/payment modules are not implemented.

Alternatives considered: internal events have the least operational cost but limited recovery; outbox plus existing BullMQ avoids another broker; outbox plus RabbitMQ adds operations work but directly meets the capstone objective. Select the third approach only for booking. Preserve existing event producers/listeners; do not globally replace their adapter and silently change delivery semantics.

## Transaction boundaries

BookingService performs authentication/ownership checks, state validation, capacity checks, and writes synchronously. Only CONFIRMED bookings reserve seats. PENDING manual requests do not reserve capacity. Confirmation locks the trip and rechecks all overlapping legs in the same transaction as state and reservation changes. Automatic approval performs the same transaction without a manual pending stage.

Write the booking event to outbox_events using that transaction's EntityManager. Rollback removes both changes and event. Do not call RabbitMQ or Firebase while holding the trip lock. A broker outage does not invalidate a committed booking. Duplicate commands that leave state unchanged must not generate another transition event.

Manual PENDING requests have expires_at equal to the saved passenger planned pickup timestamp, not necessarily trip departure. At now >= expires_at, confirmation is forbidden. Confirmation and expiry acquire locks in the same order (trip, then booking), re-read state and check database time after acquiring locks. The expired request transitions to EXPIRED with booking.expired in the same transaction; confirmation reports the Vietnamese error only after that expiry transaction commits, so throwing does not roll back the expiry. If confirmation was validly applied before the deadline, a later expiry attempt is a no-op. PENDING expiry releases no seats. CONFIRMED passenger no-show is outside this workflow.

The worker periodically reconciles due PENDING requests from PostgreSQL, with an indexed (status, expires_at) lookup, bounded batches, and per-booking transactions. This makes expiry independent of broker availability and avoids depending on successful enqueue after booking creation. A nominal 30-second scan cadence is proposed; API confirmation always checks the deadline regardless of scan delay. Recovery scans include overdue rows after restart. Repeated scans produce only one committed transition/event.

## Message contracts and recipients

Proposed version-1 envelope: eventId UUID, eventName, schemaVersion=1, aggregateId (booking ID), aggregateVersion (monotonic booking transition number), occurredAt UTC timestamp, correlationId, and payload. Persist the envelope once; retries and replay preserve its identity and contents.

Supported events:

| Event | Recipient |
|---|---|
| booking.requested | Trip driver for manual PENDING requests |
| booking.confirmed | Passenger |
| booking.rejected | Passenger |
| booking.cancelled | Other booking stakeholder, determined from actor |
| booking.expired | Passenger whose manual request expired |

Payload carries tripId, passengerId, driverId, actorId, resulting booking status, and booking code. Avoid GPS, document/media URLs, push tokens, and raw third-party errors. Resolve recipients from server-owned data. Automatic confirmation emits booking.confirmed without a misleading pending-request event.

Validate the envelope and payload before processing. Event notifications describe historical transitions; they do not overwrite booking state. Store aggregateVersion for ordering the timeline and do not assume retries preserve arrival order. Opening a notification queries current booking state.

## Durable records

Proposed tables, implemented through migrations:

- outbox_events: id/eventId, eventName, aggregateId, aggregateVersion, schemaVersion, payload/envelope, occurredAt, createdAt, publishedAt, attempts, nextAttemptAt, leaseOwner, leaseUntil, lastError. Unique eventId. Index eligible unpublished rows. Used for booking events and notification.push_requested events.
- notifications: id, eventId, recipientId, notificationType, bookingId, aggregateVersion, title, body, createdAt, readAt. Unique (eventId, recipientId, notificationType). Index (recipientId, createdAt, id). Store Vietnamese user-facing copy; list/read APIs enforce JWT ownership and use pagination.
- message_receipts: consumerName, eventId, processedAt; unique (consumerName, eventId). Commit with database effects, never before them.
- push_deliveries: id, notificationId, deviceTokenId, status, attempts, sentAt, lastError; unique (notificationId, deviceTokenId). Track each device independently. Revalidate current token ownership before sending; account switches must not disclose another user's notifications.
- message_replays: id, sourceQueue, eventId, operatorId, reason, requestedAt, outcome. Do not log raw tokens or sensitive payloads.

Notification consumer transaction: insert receipt, insert notification if absent, create a deterministic push request in outbox. Any failure rolls back all three. Duplicate delivery commits no additional notification or push request. Push requests reference notificationId, not a duplicated raw token list. Token targets are snapshotted durably on first push processing; retry only unfinished targets.

## Publishing and topology

Use a durable topic exchange routeshare.booking.events.v1 and a durable work exchange routeshare.notification.work.v1. Proposed queues: booking.notifications.v1 and notification.push.v1, with separate retry queues and terminal DLQs. Routing keys are event names and notification.push_requested. Queue names and schema version are configuration contracts, not user-facing strings.

The relay depends on EventPublisher; retry and replay depend on MessagePublisher, which also supports forwarding original message bytes. MessagingPublisherModule binds the MESSAGE_PUBLISHER token to RabbitMqPublisherAdapter. The worker owns connection/channel lifecycle and binds the active confirm channel through RabbitPublisherChannel. Each in-flight publish retains its original channel across reconnection. API business services only write the transactional outbox; they do not publish directly to RabbitMQ.

Outbox workers claim batches with a short transaction using FOR UPDATE SKIP LOCKED and expiring leases, publish outside the database lock, and mark published only after publisher confirmation. Use persistent messages, mandatory routing, and handle returned messages as publication failures. Confirmation without route acceptance must not mark the record sent. Lease recovery can republish; consumers therefore deduplicate. Publisher failure reschedules the persisted row with bounded delay and alerting; it does not discard the event after a retry limit.

Use manual consumer acknowledgements and bounded prefetch. ACK only after database effects commit, or after a durable retry/DLQ handoff has been confirmed. If the handoff fails, keep the original unacknowledged and recover the connection rather than acknowledging away the only copy. On shutdown, stop accepting deliveries and drain or leave unfinished deliveries unacknowledged.

Use explicit retry publication with confirms and dedicated TTL retry queues rather than an immediate requeue loop. The reliability tests must cover retry-queue forwarding failures. The implementation must use a RabbitMQ queue configuration supporting at-least-once dead-letter forwarding, and verify it against the pinned broker version before release.

## Retry, DLQ, and replay

Initial processing plus three delayed retries: 10 seconds, 60 seconds, 300 seconds. Preserve eventId and increment a transport attempt counter. Timeouts, service outages, and rate limits are transient. Invalid schemas and unsupported versions go directly to the consumer's DLQ. Exhausted transient failures go to that DLQ. Do not let a failing later batch resend successful earlier device targets.

Expired/unregistered push tokens are removed using existing token lifecycle rules and their targets complete without retry. No eligible device token completes the push request without affecting the in-app notification. Push success followed by a crash before recording success can send a duplicate push: exactly-once external delivery is not promised.

RabbitMQ Management supports inspection. Provide an operator-only CLI for bounded replay by source queue/eventId with a required reason. Persist replay intent, preserve eventId, reset the transport retry budget for this replay, and confirm republish before acknowledging the source DLQ delivery. Replays must remain harmless if repeated. Unfinished replay intent is observable/recoverable; no public unauthenticated replay endpoint or admin UI is included.

## Deployment, security, and operations

Run API and worker from the same build with separate entry points. API does not start consumers; worker does not open GraphQL. Both validate their required environment variables at startup. Broker disconnection degrades worker readiness and triggers reconnect with backoff; API remains able to commit booking/outbox records while PostgreSQL is healthy.

Deploy one RabbitMQ node with durable volume and Management UI for the capstone. Pin a supported image version during implementation and verify queue/retry features against that version. A single node tolerates supported restart/recovery scenarios, not permanent volume or node loss. Do not claim high availability from durable/quorum queue terminology. Keep credentials outside source; restrict broker and Management access, use least-privilege vhost permissions, and TLS for nonlocal connections.

Structured logs include eventId, correlationId, bookingId, consumer, attempt, and sanitized error category. Monitor pending outbox count and oldest age, queue ready/unacked counts, retry/DLQ counts, consumer health, and push failures. Retain terminal DLQ messages until an operator resolves them; do not silently expire them. Archival/purge tooling is outside the first slice and must not delete unresolved delivery evidence.

## Acceptance and failure demonstrations

Use local disposable PostgreSQL/PostGIS and RabbitMQ; never remote Azure PostgreSQL for these checks.

1. Booking rollback produces neither transition nor outbox event; successful confirmation atomically changes capacity and writes exactly one event.
2. Concurrent confirmations for the last overlapping seat yield one success; PENDING requests do not consume capacity. Unauthorized callers cannot confirm/cancel another owner's booking.
3. Stop RabbitMQ, commit a booking, restart RabbitMQ: the outbox eventually delivers the original event.
4. Crash publisher after broker acceptance but before publishedAt: repeated delivery creates one notification and one durable push request per recipient.
5. Crash notification consumer before/after commit and ACK: transaction rollback or receipt deduplication prevents partial and duplicate database effects.
6. Simulate transient failure: observe 10/60/300-second retries and terminal DLQ. Invalid envelope goes directly to DLQ.
7. Fail retry/DLQ publication or forwarding: no premature ACK and no silently lost original message.
8. Mixed push batch succeeds/fails: retry only failed targets; invalid tokens and no-token cases terminate correctly. Reassigned tokens never receive former-owner content.
9. Replay a DLQ message twice: one in-app notification, stable event identity, authorized operator audit, and no resend of recorded successful targets.
10. Broker/worker restart preserves pending work on the configured volume. Out-of-order transition delivery does not regress booking state.
11. Notification list/read operations reject cross-user access. Metrics reveal broker outage, stalled outbox, and nonempty DLQ.
12. Expiry uses passenger pickup time even when later than trip departure. At the exact deadline, confirmation is rejected and expiry plus its outbox event commits. Race expiry against confirmation under the shared lock order; only one transition wins. Repeated scans, delayed scans, and worker restart do not duplicate expiry events; CONFIRMED bookings never expire through this path.

## Review boundary

This spec and its implementation plan are approved for inline messaging implementation. Real booking/route integration remains subject to its separate design prerequisite. Commits, pushes and merges require explicit authorization.

References: https://www.rabbitmq.com/docs/reliability and https://www.rabbitmq.com/docs/dlx.
