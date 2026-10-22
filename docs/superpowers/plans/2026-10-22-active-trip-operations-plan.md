# Active Trip Operations Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline, as required by workspace rules. Do not spawn subagents. Steps use checkboxes for tracking.

**Goal:** Let drivers and passengers operate an active trip from Home through tracking, verified pickup, dropoff and finalized interval charges.

**Architecture:** Extend the existing modular monolith with small transactional operation services. PostgreSQL owns trip/booking/events/costs; Redis holds transient positions, boarding codes and attempt limits. Mobile uses Apollo server data, foreground GPS and existing saved MapLibre geometry.

**Tech Stack:** NestJS code-first GraphQL, TypeORM/PostgreSQL/PostGIS, Redis, BullMQ, Expo/React Native, Apollo, MapLibre.

**Spec:** `Backend/docs/superpowers/specs/2026-10-22-active-trip-operations-design.md` (workspace-relative).

## Global constraints

- Implementation method: inline; preserve current changes and user-owned servers. Recheck Git status before editing because files may change during planning. Use feat/* branches; do not commit/push without new authorization for that work.
- All product messages Vietnamese; documentation English. No production/remote-DB test runs, new messaging stack or dependency upgrades.
- Start window: [departure -15 minutes, departure +15 minutes), database clock. Lock order: trip, then bookings sorted by ID. State and related inbox rows share the transaction; phone push follows commit.
- Stop new requests after start, but keep existing PENDING requests until their appointment unless reliably passed. Only CONFIRMED reserves capacity.
- Keep appointment immutable, live ETA separate. Late cancellation protection latches at 15 minutes; pre-BOARD cancellation always remains available. No automatic passenger fault or fines.
- Four-digit Redis boarding codes including leading zeroes, five failed guesses per five minutes, distinct login-OTP namespace. Redis loss never permits driver bypass.
- Initial defaults: uploads no faster than 5 seconds moving, heartbeat 15 seconds stationary; focused viewer polling 5 seconds; GPS age 30 seconds, future skew 5 seconds, accuracy 50 metres; proximity 150 metres; off-route 100 metres; passed-point confirmation two usable samples 100 route metres beyond pickup. Server-owned typed settings validate positive values and coherent relationships.
- Latest location only; operation evidence retained 30 days except dispute holds. No continuous trace. GPS is evidence, not proof.
- No turn-by-turn, rerouting, background GPS, endpoint edits, early-dropoff repricing or payment execution.
- Release all three slices together for real users; intermediate start/tracking builds are controlled development acceptance only. Never enable starting for users without a viable completion flow.

## Review focus

1. Concurrent edits/legacy rows: additive migrations and mappings must preserve existing trips and confirmed bookings (Task 1).
2. Looping/parallel roads and inaccurate GPS: do not advance ambiguous progress, approve a passed point or report a false absence (Tasks 3, 6).
3. Redis flush/reconnect: deny unreliable actions while preserving cancellation and committed boarding outcomes (Tasks 3, 6).
4. Same-point dropoff/pickup and partial attendance: order actions and conserve interval cost with fixed booked seats (Tasks 4, 8).
5. Account switch/termination: revoke location/code access and clear local sensitive caches on logout and closed booking (Tasks 5, 7).

## Shared interfaces

Introduce `Backend/src/modules/trips/dto/active-trip.dto.ts` and matching `Frontend-mobile/src/types/active-trip.ts`:
- `DriverPositionInput`: latitude, longitude, accuracyMeters, sampledAt, monotonically increasing sampleSequence, optional bearing. Driver identity comes only from JWT.
- `RouteProgress`: routeLegId, fraction, routeMeters, sampledAt, receivedAt, quality (`USABLE`, `STALE`, `OFF_ROUTE`, `AMBIGUOUS`).
- `ActiveMilestone`: stable ID, routeLegId/fraction, type (`PICKUP`, `DROPOFF`, `REST`, `DESTINATION`), saved location, appointment, optional ETA, ordered booking IDs for the driver only. Separate passenger DTO contains only their own booking and scheduled rests.
- `ActiveTripView`: trip ID/status, actualStartedAt, role, authorized latest vehicle position or null, positionQuality, nextMilestone, role-filtered milestones, pendingCount (driver only), own booking operation state (passenger only).
- `BookingOperationState`: `WAITING`, `ONBOARD`, `ALIGHTED`, `CLOSED`, derived from BookingStatus and unique BOARD/ALIGHT events; not a new business-status enum.
- Every view checks authorization from PostgreSQL before reading Redis. No passenger IDs from client arguments. Code endpoints are separate from shared views.

## Slice 1 — Start, Home and live route

### Task 1: Add operation storage and typed configuration

**Files:** create `Backend/src/core/database/migrations/1792972800000-AddActiveTripOperations.ts`; modify trip/booking entities, settings registry and settings DTOs; create `Backend/src/modules/bookings/entities/booking-stop-event.entity.ts`, `Backend/src/modules/trips/entities/trip-operation-event.entity.ts`, `Backend/src/modules/trips/dto/active-trip.dto.ts` and `Backend/src/modules/trips/services/active-trip-policy.service.ts`.

**Interfaces:** policy `getPolicy(): Promise<ActiveTripPolicy>` supplies the exact defaults above. Register entities in owning modules. Audit existing foundation migration's booking_stop_events definition and reuse it rather than creating a competing table.

- [ ] Write migration/policy regression assertions: legacy booking rows remain valid; duplicate BOARD or ALIGHT for one booking is rejected; invalid setting values fail visibly rather than defaulting.
- [ ] Run new focused tests and observe expected failure before implementation.
- [ ] Add nullable actual start/completion timestamps; booking arrival and cancellation metadata, late-protection timestamp; BOARD/ALIGHT evidence, unique constraints; minimal rest-operation events. Store only latest accepted route progress in Redis, never continuous GPS. Reuse existing fields where present. Add typed, admin-validated policy fields and evidence-expiry/dispute-hold fields.
- [ ] Verify migration on a local disposable DB only; inspect generated constraints and downgrade behavior. If no local DB is available, report migration execution unverified rather than using cloud DB.

### Task 2: Transactional start and stakeholder notifications

**Files:** create `Backend/src/modules/trips/services/trip-operation.service.ts` and `.spec.ts`, `Backend/src/modules/trips/active-trips.resolver.ts`; modify trips module and existing no-show service tests; reuse NotificationDeliveryService.

**Interfaces:** `start(driverId: string, tripId: string): Promise<Trip>`; GraphQL `startTrip(tripId: ID!): Trip!`. No-show still processes only overdue PUBLISHED trips.

- [ ] Test exact boundaries (-15m accepted, +15m rejected), wrong owner, start without passengers, already-started retry and start/no-show interleaving. Assert one durable notification per stakeholder/milestone and no push before commit.
- [ ] Run targeted test, observe failure, then implement database-time validation and locking, actualStartedAt, idempotent milestone IDs and inbox persistence.
- [ ] Rerun operation/no-show tests; verify rollback leaves no partial state and notification push failure does not undo start.

### Task 3: Fresh position, route progress and ETA

**Files:** create `Backend/src/modules/trips/services/trip-position.service.ts`, `route-progress.engine.ts`, `active-trip-eta.engine.ts`, `active-trip-query.service.ts` and corresponding focused tests; add position input DTO and wire resolver/module. Reuse `Backend/src/core/redis/redis.service.ts` strict client access, with no in-memory fallback for authoritative checks.

**Interfaces:** `publish(driverId, tripId, input: DriverPositionInput): Promise<RouteProgress>`; `getView(actorId, tripId, bookingId?): Promise<ActiveTripView>`; pure `projectProgress(savedLegs, previous, sample): RouteProgress` and `estimateMilestones(progress, milestones, savedTravel): ActiveMilestone[]`. GraphQL `updateTripPosition` and `activeTrip` map to these methods.

- [ ] Test stale/future/duplicate/out-of-order samples, route loops, ambiguous crossings, off-route fixes, GPS accuracy threshold, Redis unavailable, terminal-state reads and stranger/PENDING passenger access.
- [ ] Observe failing tests. Implement typed location validation and atomic compare/update of Redis sample sequence. Serialize accepted progress with the trip lock for dependent state changes. A TTL-expired state never becomes fresh merely because it was fetched again. Avoid a DB write of every GPS sample.
- [ ] Implement ETA from saved route travel metadata, necessary earlier appointment waits and remaining rests exactly once. Latch trustworthy ETA delay eligibility transactionally. Exclude canceled/absent milestones; preserve grouped waits using the maximum appointment. Tests assert early pickup wait and elapsed rest are not added twice.
- [ ] Add authenticated GraphQL view with role-specific projection, status checked before Redis, null position/ETA on unavailable data, and explicit last-update time. Rerun only new engine/service tests.

### Task 4: Active approval and itinerary rules

**Files:** modify `Backend/src/modules/bookings/services/booking-command.service.ts`, `pending-capacity.service.ts`, owning reason enum and booking DTO; create `Backend/src/modules/trips/services/active-itinerary.service.ts` and focused tests; extend booking notification templates.

**Interfaces:** `getMilestones(manager, tripId): Promise<ActiveMilestone[]>`; `reconcilePassedRequests(manager, trip, progress): Promise<ChangedBooking[]>` reuses standard transition/notification paths. Extend confirm's accepted trip states explicitly, not via a UI-only override.

- [ ] Assert fresh unpassed IN_PROGRESS approval before appointment succeeds; stale/ambiguous progress blocks approval without closing requests; two qualifying forward samples reject a passed pickup with PICKUP_PASSED; exact appointment expires. New create on IN_PROGRESS fails.
- [ ] Observe failure, implement under trip lock, preserve capacity checks and original deadline. Reconcile passed PENDING requests when accepted progress advances, including just before approval; return changed bookings for both-party durable notices.
- [ ] Build ordered milestones by leg/fraction, not coordinate distance. Group the same coordinate at the same route occurrence, keep loop visits separate, and enforce ALIGHT-before-BOARD when capacity depends on released seats. Late confirmation body says vehicle is already moving; missing ETA is explicit.
- [ ] Rerun booking transition, capacity, itinerary and notification regressions.

### Task 5: Mobile active Home and role-specific map

**Files:** create `Frontend-mobile/app/active-trip.tsx`, `src/hooks/use-active-trip.ts`, `src/components/active-trip/active-trip-map.tsx`, `active-trip-sheet.tsx`, `active-trip-card.tsx`, `src/types/active-trip.ts`, GraphQL active-trip queries/mutations; modify `app/(tabs)/index.tsx`, `src/hooks/use-home-summary.ts`, published trip detail and push navigation.

**Interfaces:** `useActiveTrip({tripId, bookingId?})` owns Apollo view, focused polling, foreground GPS lifecycle, refetch and commands. Thin screen composes map/sheet. `myActiveTrips` is an owner-scoped backend query, separately implemented in Task 3's query service/resolver, with no future-time filter or arbitrary recent-history page filter.

- [ ] Write focused integration regressions: active card outranks upcoming; opening carries IDs only; foreground/resume refetches; background stops uploads/polling; denied passenger GPS still permits authorized vehicle viewing; switched account cannot reuse previous location cache. Observe failure.
- [ ] Implement driver map-following/heading and saved geometry with manual-pan/recenter, next milestone sheet, badge without automatic expansion, own-position/vehicle distinction and stale/off-route Vietnamese feedback. Use existing map components and no Directions calls. Reflect operation states and upcoming rests; never show another passenger's private stops in passenger DTO/UI.
- [ ] Keep start button time-gated by server result, include dev acceptance boundaries, and synchronize notification-open routes to active view. No optimistic BOARD/ALIGHT or hidden fire-and-forget errors.
- [ ] Run focused screen/hook tests and FE typecheck once after edits; native two-emulator verification is reported separately.

## Slice 2 — Verified pickup, cancellation and absence

### Task 6: Redis code and transactional booking operations

**Files:** create `Backend/src/modules/bookings/services/boarding-code.service.ts`, `booking-operation.service.ts` and `.spec.ts`; extend bookings resolver/module, booking event constants and notification content; integrate Task 1 events and Task 3 proximity.

**Interfaces:** `getOrIssue(passengerId, bookingId): Promise<{code: string; generation: string}>`; `arrive(driverId, bookingId): Promise<Booking>`; `board(driverId, bookingId, code: string): Promise<Booking>`; `reportAbsence(driverId, bookingId, explanation?): Promise<Booking>`; extend existing cancellation input with optional reason and nullable free-text explanation (max 200 characters).

- [ ] Test 0047 is preserved, invalid formats rejected, only passenger can retrieve code, driver guessing throttled after five failures, regeneration does not clear budget, and Redis errors never permit bypass. Test canceled/boarded retry, concurrent cancellation/BOARD, absent without verified arrival, and late protection despite missing GPS.
- [ ] Observe failure. Use a dedicated Redis namespace, cryptographic random generation, bounded 24-hour TTL with replacement for still-eligible booking; atomic guess limiting. Issuance/replacement and BOARD use trip then booking locks. Verify current generation, persist BOARD and notify in the same DB transaction, then conditionally delete that generation after commit. Failed commit preserves retryability; failed cleanup cannot authorize a second BOARD.
- [ ] Extend pre-BOARD cancellation beyond original appointment; latch fault-free protection at database appointment+15m even without GPS. Report absence at/after appointment only following verified arrival, no extra wait, with CANCELLED reason PASSENGER_ABSENCE_REPORTED; no charge/penalty/fault finding. Store evidence and optional explanation and notify both parties.
- [ ] Integrate 30-day evidence expiry into the existing BullMQ recovery pattern using bounded batches, retaining dispute-held rows. Use existing authorized reporting/admin evidence reads; never grant broad GPS access or create a new dispute workflow. Verify purge boundaries and holds with local fixtures.
- [ ] Rerun focused code/operation tests; do not use live Redis/DB credentials in normal unit tests.

### Task 7: Mobile pickup and dispute-friendly UI

**Files:** create `Frontend-mobile/src/components/active-trip/boarding-code-card.tsx`, `driver-booking-action.tsx`; extend active-trip hook/sheet, booking detail, booking cancellation mutation and local secure-cache cleanup.

**Interfaces:** add code retrieval, arrival, BOARD and absence commands from Task 6 to typed hook methods. Store downloaded code only in signed-in passenger's protected cache, never general shared Apollo persistence or telemetry.

- [ ] Test passenger offline code display versus invalidated/reissued code, no driver code leak, cancelled/boarded response reconciliation, optional cancellation reason and reported-absence wording without fault accusations. Observe failure.
- [ ] Implement proximity-contextual actions, driver code entry, limited retry feedback and reconnect-before-actions. Keep cancellation available offline as a pending user intent requiring online server confirmation; never display successful cancellation before server commit.
- [ ] Show onboard view only after server BOARD; clear code on logout, terminal state or boarding and remove stale vehicle data after revocation. Link to existing report flow with booking reference.
- [ ] Run focused native-screen integration regressions and typecheck.

## Slice 3 — Dropoff, finalization and acceptance

### Task 8: Dropoff and conserved final fares

**Files:** extend `booking-operation.service.ts` with `alight(driverId, bookingId): Promise<Booking>`; extend `trip-operation.service.ts` with `complete(driverId, tripId): Promise<Trip>`; create `Backend/src/modules/bookings/engines/finalized-fare.engine.ts` and `.spec.ts`; extend event/notification constants and booked-segment persistence.

**Interfaces:** pure `allocateFinalizedFare(input: {spans, boardedBookings, rates, feePolicy}): FinalizedBookingFare[]` uses the existing money/rounding policy from estimated fare engine, with fixed booked-seat weights; never floating-point ad-hoc currency arithmetic.

- [ ] Test ALIGHT requires prior BOARD and fresh proximity; trip completion rejects remaining onboard/unresolved confirmed bookings and wrong owner/location. Test repeated completion and rollback during fare/inbox writes.
- [ ] Test a boarded 2-seat booking pays weight 2 even with partial attendance; absent booking pays zero; empty interval pays zero; non-overlapping booking intervals share no charges; boundary ALIGHT precedes BOARD and allocated amounts conserve interval totals using existing rounding.
- [ ] Observe failure, implement unique ALIGHT and transactionally finalize booking_segments amounts/finalized_at, booking totals/fare_status, eligible COMPLETED statuses, trip actualCompletedAt and recipient notices. Invalidate live/code access immediately on authoritative state; clean Redis after commit. No provider payment status mutation.
- [ ] Record actual scheduled-rest arrival/departure through owner-authorized `arriveRest(driverId, tripId, stopId)` / `departRest(...)` in trip-operation service, validated against the next ordered rest and proximity; use the same evidence/idempotency rules. ETA consumes elapsed actual wait once. No new/changed published rests.
- [ ] Run targeted money/state regression tests and backend typecheck after the slice is complete.

### Task 9: Finish UI and joint release verification

**Files:** extend active-trip screen/sheet with dropoff/rest/completion actions, finalized booking summary and role Home query refresh; add `Frontend-mobile/src/__tests__/active-trip-flow.test.tsx`; update master context implementation status only for completed slices.

- [ ] Test unresolved booking prevents finish; grouped actions retain separate booking codes; ALIGHT immediately revokes passenger tracking; completed totals say finalized, not paid. Observe failure, then implement thin typed UI actions against Task 8.
- [ ] Run focused backend suites covering matching/capacity authorization/state/final fares and relevant mobile screens; run BE/FE typecheck once. Use local transactional integration tests for locks/unique constraints where available; report unavailable checks explicitly.
- [ ] Two-emulator acceptance: manual and auto approval, start notice, foreground movement, early wait, late cancellation, stale/off-route GPS, active approval/passed request, code 0047 and Redis recovery, absence report, grouped dropoff/pickup, finish and account switching. User runs FE/BE; request simulator movement assistance only where needed.
- [ ] Review state races, location/code privacy, query batching, polling cleanup and docs consistency. Correct contradictory old master rules rather than accumulating conflicting instructions. Keep evidence collection bounded.
- [ ] Present slice results and limitations for user review. Only after explicit authorization, commit by independently verified feature; Backend migrations/API precede dependent mobile deployment, and expose real-user start only after all slices pass acceptance. Do not merge or push implicitly.

## Commands and execution discipline

From Backend: `node node_modules/jest/bin/jest.js --runInBand --runTestsByPath <exact focused spec paths> --cacheDirectory=<writable workspace cache>`; expected targeted suites PASS. Use runTestsByPath, not a version-dependent pattern flag. Typecheck: `node node_modules/typescript/bin/tsc --noEmit --incremental false`.

From Frontend-mobile: `npm run typecheck`; focused Jest via the local Jest entry point with exact file paths and writable cache. Await React Native Testing Library render/events per installed version. Preserve Husky/lint-staged when later committing. Avoid tests that merely assert text literals or forwarded props.

Observe the new regression fail before implementation, then verify green. Repeat broader checks only after meaningful edits or new failures. Do not repeat full suites for cosmetic edits, start remote infrastructure or run watchers. No test is needed for this planning-only document change.

## Review status

Self-review: every spec section maps to Tasks 1–9; code namespace/TTL/cleanup and privacy agree across slices. Pending requests, rest timing and interval charging retain their fixed-route contracts. The 24-hour replaceable code TTL is a technical default proposed by this plan. This plan is ready for user review, not execution approval, and grants no commit permission.
