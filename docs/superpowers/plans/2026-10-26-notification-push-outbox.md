# Notification Push Outbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task inline. Workspace rules prohibit subagents. Steps use checkbox syntax for tracking.

**Goal:** Make booking and trip notification intent durable without delaying ordinary push until a recovery scan.

**Architecture:** Persist business state, both stakeholder inbox rows and push intents in one PostgreSQL transaction. Immediately enqueue IDs after commit; API-hosted BullMQ workers deliver to devices, with independent 30-second database recovery.

**Tech Stack:** Existing NestJS, TypeORM/PostgreSQL, BullMQ/Redis, firebase-admin and Jest; no new service or dependency by default.

**Spec:** `../specs/2026-10-26-notification-push-outbox-design.md`

## Global Constraints

- Five send attempts per device; exponential backoff from 2 seconds plus jitter, respecting provider retry hints.
- 24-hour push deadline and current-state relevance checks; inbox remains independent.
- Failed Redis jobs retained for 7 days/10,000 jobs; PostgreSQL preserves delivery results.
- Preserve Vietnamese content, actor notifications, seat locks, appointment rules and review eligibility.
- Provider acceptance is not device delivery. At-least-once sending can duplicate after uncertain acknowledgment.
- No remote database tests, extra messaging Compose stack, mobile polling, dashboard or automatic historical replay.
- No commits/pushes without explicit authorization. Proposed feature commits below are boundaries, not permission.

## Review Focus

- Crash between commit and enqueue: recovery must find the intent (Task 2).
- Redis loss or retained failed job ID: no lost intent or reset attempt budget (Task 2).Chỉ 
- Token reassignment and partial success: no cross-account send or resend of known successes (Task 3).
- State changes while queued: skip superseded actionable notices (Task 3).
- Duplicate legacy/new processing: one inbox and one delivery intent (Task 4).

## File map and shared interfaces

All paths below are relative to Backend. Existing notification services remain under `src/modules/notifications/services/`, processors under `queues/`.

Create:
- `src/core/database/migrations/1793155200000-AddNotificationPushOutbox.ts`: additive schema and indexes, reversible without altering business state.
- `src/modules/notifications/services/notification-push-outbox.service.ts` and `.spec.ts`: transaction writes, due claims, device outcomes, fencing and replay audit.
- `src/modules/notifications/services/notification-push-dispatcher.service.ts` and `.spec.ts`: immediate enqueue and independent recovery timer.
- `src/modules/notifications/services/notification-push-policy.ts` and `.spec.ts`: expiry/relevance and retry classification.
- `src/modules/notifications/queues/notification-push.queue.ts` and `notification-push.processor.ts`: ID-only jobs and worker orchestration.

Modify existing `notification-delivery.service.ts`, `firebase-notification.service.ts`, `booking-notification.service.ts`, `notifications.module.ts`, owning booking/trip writers and focused existing specs. Keep types with their owning service/queue; reuse booking enums/events.

Interfaces to implement:
- `persist(manager, batch): Promise<CreatedNotification[]>` remains the shared inbox entry point and atomically inserts a unique outbox intent for every notification.
- `enqueueCreated(created: CreatedNotification[]): Promise<void>` attempts bounded Redis enqueue, never calls Firebase or changes committed business success into failure.
- `dispatchDue(limit: number): Promise<void>` recovers due/abandoned work; initial engineering defaults: batch 100, worker concurrency 5, no overlapping scanner calls per instance.
- `deliver(outboxId: string): Promise<void>` claims with fencing, snapshots eligible devices, checks relevance/ownership, sends unfinished devices and persists outcomes.
- `replayFailed(outboxId: string, actorId: string, reason: string): Promise<void>` requires admin authorization, audits a new generation with a fresh bounded budget; no UI or automatic replay.

### Task 1: Transactional persistence

- [ ] Add failing focused assertions to `notification-delivery.service.spec.ts`: rollback leaves neither inbox nor intent; duplicate event creates one intent; both recipients receive separate intents.
- [ ] Run `npm test -- --runInBand notification-delivery.service.spec.ts`; confirm the new assertions fail for missing outbox behavior.
- [ ] Add migration with unique notification FK, due-state partial indexes, lease generation, available/expiry timestamps and per-device attempt/outcome records. Token deletion must preserve audit history. Keep raw tokens in the existing token table only.
- [ ] Implement the outbox service and integrate `persist` using the supplied EntityManager, without opening a second transaction or contacting Redis.
- [ ] Run the focused tests and `npx tsc --noEmit`; expect success. Verify rollback and uniqueness against explicitly isolated local PostgreSQL before declaring atomicity proven.
- [ ] Prepare feature boundary: `feat(notifications): persist transactional push intents`.

### Task 2: Immediate dispatch and recovery

- [ ] Write dispatcher tests using fake timers: enqueue immediately after commit, never before; timer runs every 30 seconds; Redis errors leave recoverable state; timer shuts down cleanly.
- [ ] Write recovery assertions: two claims cannot own the same lease; stale generation cannot acknowledge; missing Redis job is recreated without resetting DB attempts; retained failed IDs cannot block eligible recovery.
- [ ] Run `npm test -- --runInBand notification-push-dispatcher notification-push-outbox`; confirm missing implementation fails.
- [ ] Implement ID-only deterministic jobs, bounded enqueue, short SKIP LOCKED claims and timer lifecycle. Use generation in job identity for explicit replay; do not hold DB locks over network calls. Reconcile existing job state before re-enqueueing.
- [ ] Verify installed Firebase transport supports a real request deadline and cancellation semantics before selecting lease duration. Do not substitute Promise.race for transport cancellation. A delayed or crashed worker must remain safely fenced.
- [ ] Run focused tests plus isolated local PostgreSQL/Redis recovery checks, including Redis loss and process death before enqueue. Do not create a separate persistent test stack.
- [ ] Prepare feature boundary: `feat(notifications): dispatch and recover outbox jobs` (depends on Task 1).

### Task 3: Device delivery, policy and failed-work handling

- [ ] Add policy/device tests: five-send limit survives recreated jobs; partial success retries only failed devices; reassigned/invalid tokens are terminal; no-device ends cleanly; newly registered devices do not receive old backlog.
- [ ] Add state tests for REQUESTED, CONFIRMED, ARRIVED, BOARDED, trip start/reminder and historical terminal/ALIGHT notices; assert expiry after 24 hours and skip superseded actions without deleting inbox.
- [ ] Add replay tests: non-admin denied, operator/reason audited, only failed devices reopened, successful devices unchanged, bounded new generation.
- [ ] Run focused tests and confirm expected missing behavior fails.
- [ ] Implement `deliver` and policy; consume per-token results from the existing Firebase adapter, preserve notification ID/title/body, increment DB attempts before transport and persist successes before scheduling failures. Honor rate hints; classify configuration/auth errors for operator attention.
- [ ] Configure five-attempt exponential retry from 2 seconds with jitter and failed retention 7 days/10,000 jobs; DB budget remains authoritative. Record safe error codes, pending age and exhausted counts without sensitive payload logging.
- [ ] Implement authorized replay as a service boundary using existing admin authorization; no public unguarded endpoint. Verify focused tests and TypeScript.
- [ ] Prepare feature boundary: `feat(notifications): track device retries and failed delivery` (depends on Tasks 1–2).

### Task 4: Migrate all booking/trip writers

- [ ] Inventory every `pushCreated`, booking queue enqueue and notification event consumer. Map each business state writer to its owning transaction before editing; do not assume the known list is exhaustive.
- [ ] Add regression assertions in existing booking command/operation and trip lifecycle specs: inbox/outbox failure rolls state back; both actor and counterpart are included; seat displacement, pending expiry and driver no-show retain their existing causes/content.
- [ ] Move booking inbox construction into `booking-command.service.ts` owning transactions via `booking-notification.service.ts`; preserve lock order and idempotent retries. Replace post-commit direct sends with `enqueueCreated`.
- [ ] Migrate `booking-operation.service.ts`, `trip-operation.service.ts`, `trip-journey-operation.service.ts`, `trip-no-show.service.ts`, `trip-position.service.ts` and any additional inventory results. Preserve review invitation and state atomicity.
- [ ] Adapt legacy `booking-notification.processor.ts` to persist idempotent inbox/outbox work and enqueue the new path; drain old jobs before removing the old queue. Never retain a parallel direct-Firebase business path.
- [ ] Wire providers without circular module imports; run focused notification, booking and lifecycle regressions plus `npx tsc --noEmit`. Recheck caller inventory for uncovered state-to-enqueue gaps.
- [ ] Prepare feature boundary: `feat(booking): migrate lifecycle notices to durable outbox` (depends on Tasks 1–3; deploy as a coordinated release).

### Task 5: Acceptance and documentation

- [ ] Run additive migration up/down/up only on an isolated local database; check EXPLAIN for bounded indexed due scans with representative terminal history. Report measured results, not inferred production performance.
- [ ] Exercise commit-before-enqueue crash, Redis outage/recovery, FCM transient/partial outcomes and exhausted work. Keep only tests with unique regression value.
- [ ] Native two-account acceptance: driver ALIGHT while passenger Home is open shows one eligible invitation; open draft survives duplicate pushes; background gets a system notice; lost push recovers on focus. User runs FE/BE; do not stop them.
- [ ] Update root/Backend master context, AGENTS summaries and `docs/system-settings-catalog.md`: technical delivery constants are not new admin settings unless justified. Update existing master SQL/bootstrap references alongside the migration; do not recreate retired RabbitMQ tables.
- [ ] Review security, state/concurrency and rollout gaps inline. Distinguish completed local tests from pending device acceptance. Do not claim full durability until all business writers are migrated.
- [ ] Present changed files, focused check results and remaining acceptance gates. Commit/push only when newly authorized.

## Execution handoff

Execute inline under the workspace agreement after plan review. No application code has been changed by this planning task. Schema, dispatcher and delivery are internal prerequisites; the coordinated caller migration is required before enabling the new business delivery path. Native receipt remains best effort even after successful provider acceptance.

## Execution result (26/10/2026)

Source work in Tasks 1–4 is complete; Task 5 local verification/documentation is complete. 80 focused tests plus 12 isolated integration checks and TypeScript passed. See `2026-10-26-notification-push-outbox-progress.md` for decisions and evidence. Native acceptance and the application database upgrade remain pending; no commits, pushes or deployments were performed.

## Approved single-flow cleanup (26/10/2026)

Remove the legacy booking queue/processor and their obsolete specs. All notification writers use transactional inbox/outbox and the notification-push queue. Rename the post-commit entry point to enqueueCreated; the booking content service no longer forwards enqueue calls. Booking commands invoke shared delivery directly after commit. Remove two callback-only forwarding cases; retain transaction, authorization, retry and deduplication regressions. Read-only cutover inspection found zero queued/active work and one failed old job; preserve that failed job and reconcile intentionally with the previous version before deployment if needed. No Redis deletion, auto-replay, commit or push is authorized by this cleanup.
