# Recurring Trips and Published-trip Changes Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan inline, task by task. Do not spawn subagents. Design/plan approval does not authorize commits, pushes, cloud migrations or server restarts.

**Goal:** Publish explicitly confirmed seven-day batches and safely edit/cancel trips while preserving passenger appointments and admin evidence.

**Architecture:** Extract transaction-aware publication from the existing one-trip writer. PostgreSQL owns templates, batch idempotency, occurrence identity and trip changes; existing lifecycle BullMQ and transactional inbox/push outbox remain delivery/recovery infrastructure. Mobile reuses the publishing wizard; admin adds real read-only oversight.

**Tech Stack:** NestJS/GraphQL, TypeORM/PostgreSQL/PostGIS, Redis/BullMQ, Expo React Native, existing Next.js admin.

**Spec:** ../specs/2026-11-04-recurring-trips-and-published-trip-changes-design.md

## Global constraints

- Dates use Asia/Ho_Chi_Minh: tomorrow through today + 7 inclusive, restricted to selected weekdays and explicitly confirmed dates. No automatic extension or generation jobs.
- One synchronous confirmation writes all selected trips in one transaction; any invalid date rejects the whole batch.
- Reuse server-validated saved geometry/travel metadata; do not request Directions for each date.
- Freeze vehicle, offered seats and rate after publication. Template changes affect unpublished dates only.
- Schedule tolerance defaults to 30 minutes through settings. Compare cumulatively against original published departure; exactly the threshold retains bookings.
- Preserve original accepted pickup per booking; current appointment, search preference and live ETA remain distinct.
- Route changes and time changes beyond tolerance atomically replace the old trip and cancel active bookings. Passenger approval is never transferred.
- Ordinary cancellation requires a reason and no historical verified BOARD, including when the trip is active.
- State and both parties' inbox/push intents commit together. Redis/provider failure never becomes business rollback or proof of device delivery.
- No new automatic penalties, bulk cancellation, reminder policy, wallet work or post-BOARD cancellation workflow.
- Use Vietnamese product strings, owner/JWT and admin authorization, additive migrations and focused local tests.

## Review focus

1. Vietnam midnight between preview and confirmation: reject dates outside the current window, retain draft (Task 2).
2. Concurrent one-off publication, batch confirmation and replacement: shared resource locks prevent schedule collisions and duplicate occurrences (Tasks 1–2, 6).
3. A time shift races pending expiry: use the authoritative old deadline before shifting; never revive an expired request (Task 5).
4. Boarding races cancellation: one trip lock makes exactly one eligible state transition succeed (Task 4).
5. Commit succeeds but Redis/provider fails: retry returns the same result; recovery dispatches persisted notices and valid lifecycle jobs (Tasks 2, 4–6).

## Execution baseline and verification

- [x] Fetch latest main in Backend and Frontend-mobile before creating feat/recurring-trips. Backend PR #25 and mobile PR #35 were verified merged on 2026-11-04; local tracking refs still need refreshing.
- [x] Inspect admin branch/status before choosing its feature base. Preserve unrelated Backend .github/workflows/ci.yml and src/core/mail/mail.service.ts changes without printing secrets. Carry approved specification/policy documents into feature work without dropping them.
- [ ] Use the isolation workflow if necessary; identify actual checkout paths and do not move/restart the user's running servers.
- [ ] Before admin code, read admin-web-application/AGENTS.md and relevant bundled Next.js documentation. Follow each affected repository's AGENTS.md.
- [ ] Backend focused test command: npx jest --runInBand --runTestsByPath <listed spec paths>; expected PASS. Run npx tsc --noEmit after each backend feature.
- [ ] Mobile: npx tsc --noEmit and focused lint for changed files; add tests only for date selection, appointment baseline and retry regressions. Use existing repository test runner.
- [ ] Database/concurrency checks use explicitly local PostgreSQL/PostGIS. Never point test commands at the configured cloud database. Apply/revert new migrations only locally; report cloud migration as outstanding.

## Task 1: Shared transaction-aware publication

**Files (Backend):** Modify src/modules/trips/services/trips.service.ts and trips.module.ts; create services/trip-publication.service.ts and services/trip-schedule.service.ts; test services/trip-publication.service.spec.ts and services/trip-schedule.service.spec.ts.

**Interfaces:** TripPublicationService.prepare(driverId, input): Promise<PreparedTrip>; write(manager, driverId, prepared): Promise<Trip>. PreparedTrip contains validated route legs, relative itinerary timing and pricing inputs. TripScheduleService.lockResources(manager, driverId, vehicleIds): Promise<void>; assertNoConflict(manager, schedule, excludeTripId?): Promise<void>. Export types beside their owning service.

- [ ] Add regression assertions: one-off publication retains route/stops/pricing/reservation legs; two concurrent publications for one driver/vehicle cannot both pass overlapping schedules, including the 30-minute buffer.
- [ ] Run focused specs and confirm new concurrency cases fail before changing the writer.
- [ ] Move preparation outside the transaction and persistence into caller-owned transactions. Revalidate mutable eligibility/settings/time policies at commit. Acquire deterministic schedule advisory locks shared by all publication/edit paths; document lock ordering against existing trip/profile locks and avoid a profile-to-trip inversion.
- [ ] Delegate existing createTrip to these primitives; preserve its API and after-commit lifecycle scheduling/recovery behavior. No unrelated service rewrite.
- [ ] Run focused tests, local concurrency case and TypeScript check; inspect diff for unchanged one-off business behavior.

## Task 2: Recurring templates and atomic batch API

**Files (Backend):** Create entities/recurring-trip-template.entity.ts, recurring-trip-batch.entity.ts, recurring-trip-occurrence.entity.ts; services/recurring-trips.service.ts and .spec.ts; dto/recurring-trips.input.ts and dto/recurring-trips.dto.ts; recurring-trips.resolver.ts; additive migration under src/core/database/migrations using the repository timestamp convention. Modify trips.module.ts/entity registration and the master DB script at its existing documented location.

**Interfaces:** previewRecurringBatch(ownerId, templateId): Promise<RecurringBatchPreview>; publishRecurringBatch(ownerId, {templateId, expectedVersion, dates, clientRequestId}): Promise<RecurringBatchResult>. Preview rows include localDate, departureTime, eligibility and authorized reason; result includes committed batchId and tripIds. Template create/update is owner-only with expected version.

- [ ] Add failing cases: weekdays/omissions, Vietnam midnight rollover, stale template, eligibility revoked after preview, conflict after preview, conflicting key reuse, timeout retry, concurrent duplicate dates and Redis unavailable.
- [ ] Add database constraints: unique owner/request key on batch; unique template/local date on occurrence. Occurrence owns currentTripId so a later replacement can retain the old trip without breaking uniqueness. Store template route metadata and rest offsets durably; an expiring Redis baseline is not sufficient.
- [ ] Implement template validation through existing route/stop policies. Preview includes already-published/canceled dates and conflict reasons; it never changes departure times.
- [ ] Implement one transaction using Task 1 locks/writes and a canonical request fingerprint. Recheck every selected date, including conflicts among selected trips, before success. A failed date creates no trips. Retain blocked/failed attempt evidence separately after rollback, without success notices.
- [ ] Schedule existing lifecycle work after commit; preserve persisted batch result when enqueue fails. Ensure lifecycle recovery discovers missed jobs. Do not introduce recurring generation queues.
- [ ] Run focused specs, local constraint/rollback/concurrency tests and TypeScript check. Verify template edits and omitted dates do not cancel or regenerate posted occurrences.

## Task 3: Native recurring publication UX

**Files (Frontend-mobile):** Modify src/hooks/use-publish-trip.ts, app/(tabs)/publish.tsx, src/components/home/home-service-grid.tsx and existing trip GraphQL modules; create app/recurring-trips.tsx, src/hooks/use-recurring-trips.ts and src/components/publish/recurring-batch-preview.tsx. Add focused date-selection regression tests in the existing test layout.

**Interfaces:** Consume Task 2 template/preview/publication API. Retain the same clientRequestId across uncertain retries; generate a new key only for a genuinely new operation.

- [ ] Add assertions: deselecting one date preserves template weekdays; only eligible selected dates reach confirmation; timeout retry retains the operation key.
- [ ] Reuse the wizard for template fields and existing explicit-tap map picking. Show the explicit seven-day range, each selected date/time, conflicts and already-published dates before confirmation.
- [ ] Show one loading/confirmed batch outcome and links to actual trips. Preserve draft on validation/network errors; require fresh preview when stale. Template editing states that posted trips are unchanged.
- [ ] Verify native navigation, draft retention and date selection; run focused checks. No browser implementation for driver/passenger flows.

## Task 4: Driver cancellation with transactional evidence

**Files (Backend):** Create services/trip-change.service.ts and .spec.ts, entities/trip-change.entity.ts, dto/trip-change.input.ts and dto/trip-change.dto.ts; modify trips.resolver.ts, trips.module.ts and relevant existing notification/lifecycle services; additive migration. **Mobile:** Modify app/published-trip-detail.tsx and the existing driver active panel/operations hook plus trip mutations.

**Interfaces:** cancelTrip(ownerId, {tripId, expectedRevision, clientRequestId, explanation}): Promise<TripChangeResult>. TripChangeResult contains operationId, tripId, revision and optional replacementTripId. Reuse this result shape in Tasks 5–6. Trip change ledger records actor, typed cause, before/after, affected booking IDs and links.

- [ ] Add failing assertions: ownership, required trimmed reason, published cancellation, active-before-BOARD cancellation, historical BOARD rejection, concurrent BOARD/cancel, duplicate retry and transactional notification rollback.
- [ ] Under the existing trip lock, check current state and BOARD history; cancel active PENDING/CONFIRMED bookings and trip with DRIVER_CANCELLED. Record one idempotent operation and persist both parties' inbox/outbox in the transaction.
- [ ] Link canceled recurring occurrence without enabling regeneration. Authoritative state immediately revokes GPS/PIN; perform Redis/job cleanup after commit. Retained jobs recheck state and cannot impose no-show.
- [ ] Add compact native confirmation showing affected pending/confirmed counts and required reason. Hide ordinary cancellation after BOARD; backend remains authoritative. Preserve history and actual cancellation reason.
- [ ] Run focused transition/auth/concurrency tests and mobile/backend checks; simulate enqueue failure after commit and verify retry is not duplicate cancellation.

## Task 5: Within-tolerance schedule changes and appointment display

**Files (Backend):** Extend trip-change service/DTO/ledger; trip.entity.ts and booking.entity.ts; booking command/preview services; trip-lifecycle.processor.ts, lifecycle scheduling/recovery and pending expiry handling. Modify settings.registry.ts, settings DTO/update input, docs/system-settings-catalog.md; add additive migration and focused service specs. **Mobile:** Update trip-change form, booking journey/detail summary and trip/booking/settings GraphQL projections.

**Interfaces:** previewTripChange(ownerId, input): Promise<TripChangePreview>; changeTrip(ownerId, {tripId, expectedRevision, clientRequestId, previewFingerprint, departureTime, confirmReplacement?}): Promise<TripChangeResult>. Preview includes proposed departure, original baseline, applied tolerance, impact counts and requiresReplacement. Setting: tripScheduleChangeToleranceMinutes, default 30, validated nonnegative integer.

- [ ] Add failing cases: +30/-30 minutes retain booking; +31/-31 require replacement; successive +20 then +40 compare to original departure; a booking accepted after the first edit retains its own baseline; search/live ETA never modifies it.
- [ ] Persist original published departure, current revision and original accepted booking pickup. Backfill existing rows from known persisted current values without inventing unavailable pre-migration history; preserve immutable booking request fingerprints.
- [ ] Add tolerance through typed settings/default/validation/catalog. Under schedule/trip locks recheck eligibility, lead time, horizon, expected revision and conflicts excluding the same trip. Shift active appointments and itinerary timestamps by the same delta; preserve durations/geometry and terminal records.
- [ ] Expire requests already due against their authoritative pre-change deadline before shifting remaining pending requests. Update search projections and deadline scheduling. Make old reminder/expiry/no-show jobs verify current revision/deadline; current revision notices deduplicate separately. Recovery covers failed enqueue.
- [ ] Persist before/new times and notification intents; explain driver-caused schedule-change cancellation without automatic passenger fault. Native display highlights current time plus small earlier/later delta against that booking's original appointment.
- [ ] Run focused deadline/baseline/idempotency cases, local retime-vs-expiry test and TypeScript/mobile checks. Verify repeated requests do not create duplicate revisions or notices.

## Task 6: Atomic route and over-tolerance replacement

**Files:** Extend Backend trip-change service, DTOs, migration links and focused specs; reuse trip-publication/schedule services and existing route validation. Mobile reuses publishing route editor and adds an impact confirmation component; update notification navigation for replacement links.

**Interfaces:** Extend Task 5 change input with a validated route edit using the existing route draft contract. previewFingerprint covers edit content, revision and affected booking snapshot; re-preview if that snapshot changed. Replacement result uses Task 4 TripChangeResult.

- [ ] Add failing assertions: route/rest change cancels pending/confirmed, creates linked trip; over-limit schedule assigns DRIVER_SCHEDULE_CHANGED; route assigns DRIVER_ROUTE_CHANGED; invalid replacement rolls everything back; concurrent confirmation/start/edit is serialized.
- [ ] Prepare route once, then use shared locks and one transaction for new trip, old-trip cancellation, booking cancellations, ledger and notices. Preserve vehicle/seats/rate and validate all current publication policies. Update occurrence currentTripId without deleting the original.
- [ ] Show exact affected counts and require explicit replacement confirmation. Passenger sees reason and authorized replacement link, then must preview/request afresh with a new booking key; never transfer approval or seats.
- [ ] Run local rollback/lock tests, focused specs and mobile checks; verify queued retries and failed push cannot duplicate replacements.

## Task 7: Real admin oversight and final acceptance

**Files (Backend):** Create services/trip-change-audit.service.ts, trip-change-admin.resolver.ts and dto/trip-change-audit.dto.ts; focused authorization/projection tests. **Admin:** Modify src/lib/graphql.ts, src/lib/types.ts, src/app/(dashboard)/trips/view.tsx, trips/[id]/view.tsx and settings/view.tsx; add a recurring-template/batch detail route using existing dashboard conventions.

**Interfaces:** Admin-only cursor-paginated tripChanges and recurringBatchAttempts queries, with filters by driver/trip/template/date and confirmed-passenger impact. Project ledger, occurrence/batch results and persisted notification state; do not expose unneeded GPS/media.

- [ ] Add failing authorization and pagination assertions; ordinary users cannot enumerate another owner's records. Distinguish posted/omitted/conflict/blocked outcomes and inbox persistence/provider acceptance/failure.
- [ ] Implement JWT-before-ADMIN read resolvers and batched related data. Render concise audit timeline with original/new time, reason/explanation, actor, affected counts and replacement links; expand detail on demand. Expose tolerance in real server-owned settings UI.
- [ ] Keep mock emergency contacts/SOS unchanged. Do not turn existing proposed admin cancellation mocks into a new real write feature.
- [ ] Update root and affected repository master contexts/AGENTS with durable implemented contracts; keep pending native acceptance explicit. Update canonical DB script and setting catalog for additive schema/settings.
- [ ] Run only focused workflow/auth/financial-invariant regressions and type checks; validate migrations on local PostgreSQL/PostGIS. Native two-account acceptance: publish batch, conflict rollback, retime pending/confirmed, replace/rebook, cancel before BOARD and reject after BOARD. Verify admin evidence and real push/inbox separately.

## Delivery and commit boundaries

Dependencies: 1 → 2 → 3; 1 → 4 → 5 → 6; 2/4/5/6 → 7. No task authorizes applying cloud migrations. Ship upgraded writers only after additive migrations and deployed schema compatibility checks.

When explicitly authorized to commit, use separate verifiable Conventional Commits: publication primitives; recurring API; recurring mobile; cancellation; schedule changes; replacement; admin oversight. Keep focused tests with each feature and explain cross-repository deployment order. Do not mix unrelated CI/mail changes. PRs must state local checks, unapplied cloud migrations and native acceptance results honestly.
