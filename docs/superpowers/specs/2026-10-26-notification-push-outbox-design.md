# Durable notification push delivery

Status: full design and operational defaults approved on 26/10/2026. Implementation planning follows; commits, pushes and deployment require separate explicit authorization.

## Intent and scope

Keep booking/trip state and in-app notifications authoritative in PostgreSQL. Firebase push wakes a client to fetch authorized current state; it neither creates review eligibility nor guarantees a displayed popup.

Approved scope: use one delivery path for booking state transitions and active/trip lifecycle notices, including arrival, boarding, alighting and completion. Booking creation/confirmation/rejection/cancellation/expiry currently have an earlier state-commit-to-notification-enqueue gap; migrating only `pushCreated` would not close that gap. Closing it requires the owning transaction to persist both stakeholder inbox rows and their push intents. Existing state/seat locks, recipient rules, Vietnamese content and review eligibility remain unchanged.

No new microservice, RabbitMQ, WebSocket, admin dashboard or background GPS. The API continues to host BullMQ processors. Direct test/admin pushes can remain outside the business delivery pipeline and must not be presented as durable business notices.

## Approaches

A. Enqueue after state commit: smaller, but a crash/Redis outage before enqueue can lose delivery intent. Not selected.
B. PostgreSQL outbox plus BullMQ: persist intent atomically and recover pending work independently of Redis. Selected by the user. It adds a migration, bounded dispatcher and delivery records; provider/device receipt is still best effort.

## Transaction and dispatch

1. Within the existing business transaction, update state, write review invitation if applicable, persist idempotent passenger/driver inbox notifications, and insert one unique push-outbox record per notification. Any failure rolls the entire transaction back.
2. After commit, return the business response without awaiting Firebase. Immediately attempt best-effort BullMQ enqueue after commit without waiting for the recovery scan. Normal delivery is processed as soon as the worker receives the job; correctness across a missed enqueue depends on the DB scanner.
3. An API-owned periodic scanner (approved: every 30 seconds, for recovery) claims a bounded batch using short PostgreSQL transactions, `FOR UPDATE SKIP LOCKED` and expiring leases. It runs independently of BullMQ scheduling so Redis loss cannot erase discovery of pending intents. Do not hold DB locks while waiting for Redis or Firebase.
4. Enqueue a deterministic BullMQ job containing only an outbox ID. Duplicate enqueue/worker restarts must be safe. Store no raw push tokens, GPS, names or notification bodies in Redis jobs/logs.
5. A worker loads the persisted notification and current recipient-owned devices. It snapshots per-device delivery records, verifies token ownership before each send, and sends only devices without a terminal result. Newly registered devices do not receive a historical backlog automatically; they recover inbox state through the API.
6. Record each provider outcome. A recovery scan reclaims expired leases and work whose queue job disappeared after Redis loss. It must inspect exhausted/failed state rather than letting a retained failed job ID silently block all future recovery. Repeated scans must not spend another send attempt just to enqueue.

The scanner's independent timer and recovered enqueue do not introduce mobile polling. Worker claims use lease/fencing identifiers so a late old worker cannot overwrite a newer delivery result. Provider calls require a bounded transport deadline shorter than the claim lease; the concrete adapter must be verified before implementation, because a local Promise timeout alone does not cancel an FCM request.

## Persistence

Add a `notification_push_outbox` row linked uniquely to `notifications.id`, with state, available/lease timestamps, retry generation, safe last-error code and created/updated timestamps. Add per-device delivery rows with a unique notification/device identity, provider outcome, attempt count and last-error code. Reuse token IDs or non-reversible fingerprints; read actual credentials only from the existing protected token table. Token cleanup must preserve delivery history.

Distinguish pending/leased work, provider acceptance, no registered device, skipped/reassigned or invalid token, exhausted failure and expiry. Do not call provider acceptance `DELIVERED` or `READ`. Final notification status summarizes device outcomes and must not hide a device failure behind another device's success.

Approved expiry: a 24-hour push-send deadline, with the existing inbox retained independently; this operational default was approved on 26/10/2026. Before dispatch, time-sensitive active notices must be checked against the current owning trip/booking state so a recovered queue cannot announce an obsolete action as current. Alighting/review notices may still be relevant after completion. Approved relevance rules before sending: REQUESTED is actionable only while the booking is PENDING; CONFIRMED/ARRIVED/BOARDED notices require the corresponding current booking stage and a non-terminated trip, and must not announce a stage that has already been superseded by boarding/alighting/cancellation. A trip-start/reminder notice requires its corresponding current trip state and must not arrive as an actionable alert after termination. Terminal booking/trip notices and alighting/review invitations remain historical facts within the 24-hour send deadline; the app always fetches current authorized eligibility before showing actions. Stale pushes become skipped, not failed or deleted inbox entries. These relevance rules are part of the approved design.

## Retry and failed work

- Approved: at most five worker send attempts per device, using exponential backoff starting at 2 seconds plus jitter. Honor provider throttling/retry hints; do not hammer FCM on rate limits.
- PostgreSQL owns the durable attempt budget across queue loss/recreation. BullMQ retry options drive normal scheduling; they must not reset the DB budget. Increment a send attempt when sending, not on every scan/enqueue.
- Retry transient transport/provider failures. Invalid/unregistered tokens are pruned and terminal; ownership changes are skipped, never retried toward another account. Missing devices do not create an infinite retry loop. Configuration/auth errors need operator attention instead of blind retries.
- Persist successful device results before retrying transient failures, so known successes are not resent. A crash after FCM acceptance but before DB acknowledgment can still cause a duplicate; this cannot be made exactly-once with the current FCM API.
- Exhausted delivery stays failed in PostgreSQL and in BullMQ's retained failed set. Initially this is the operational failure bucket, not a separate DLQ service. Retention must be bounded (approved: 7 days/10,000 failed Redis jobs); clearing Redis history must never erase DB failure state or replay it automatically.
- Authorized manual replay targets failed deliveries only, records operator/reason and creates a new retry generation with an explicit bounded budget. Successful deliveries and business state are unchanged. An admin UI is outside this scope; the existing admin authorization model must guard any replay capability.

## Client behavior and safety

Foreground relevant push refetches active owned queries and review invitations; popup eligibility is checked from current server state. Deduplicate by notification/invitation IDs, and preserve an open draft. Background delivery can show a system notification; never force a review modal over other apps. Lost/expired push is recovered on app focus/foreground or explicit refresh. Existing GPS revocation remains authoritative.

## Compatibility and rollout

Additive TypeORM migration; no rewriting old business state or historical notification content. Enable the new path for newly created intents. Drain or adapt existing booking-notification jobs without creating duplicate inbox rows or a second direct Firebase send path. Sender code must not retain catch-and-swallow behavior that turns transient delivery failures into successful jobs. API and worker shutdown should leave recoverable leases.

This design replaces the old accepted best-effort gap only after the corresponding business writers are migrated; a common outbox helper alone is insufficient. Update the master context and settings catalog with the final approved scope/defaults when implementation begins.

## Verification

Focused tests must cover transaction rollback, both recipients, duplicate state calls/enqueues, restart before enqueue, Redis loss, claim expiry/stale workers, partial device failures, token reassignment/cleanup, five-attempt budget across job recreation, failed/manual replay, send expiry, and client popup deduplication/focus recovery. Use isolated local PostgreSQL/Redis for the concurrency/recovery cases, never the remote application database. Native push receipt remains a separate two-device acceptance gate.

## Approval points

The full design is approved on 26/10/2026: unified booking/trip coverage, immediate post-commit enqueue, 30-second recovery scans, five attempts per device with exponential backoff from 2 seconds plus jitter, a 24-hour deadline and state-relevance checks, and failed Redis-job retention of 7 days/10,000 jobs. Implementation must migrate all owning state transactions before claiming full durability.

## Approved single-flow cleanup (26/10/2026)

Remove the legacy booking queue/processor and their obsolete specs. All notification writers use transactional inbox/outbox and the notification-push queue. Rename the post-commit entry point to enqueueCreated; the booking content service no longer forwards enqueue calls. Booking commands invoke shared delivery directly after commit. Remove two callback-only forwarding cases; retain transaction, authorization, retry and deduplication regressions. Read-only cutover inspection found zero queued/active work and one failed old job; preserve that failed job and reconcile intentionally with the previous version before deployment if needed. No Redis deletion, auto-replay, commit or push is authorized by this cleanup.
