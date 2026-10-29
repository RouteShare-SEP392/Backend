# Journey completion and fare settlement implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task, inline. Workspace instructions prohibit normal subagent delegation. Steps use checkbox syntax. Prepare reviewable changes; commit/push only with separate explicit authorization.

**Goal:** Finalize each booking at driver-confirmed ALIGHT, notify its passenger of the amount, and record direct receipt separately, including the approved zero, early-dropoff and breakdown cases.

**Architecture:** Extend the existing NestJS modular monolith, booking/trip services and Apollo-owned mobile surfaces. Use one trip-first PostgreSQL serialization boundary for physical events, monetary allocations and exception handling; use the existing inbox/push outbox for committed notifications. Keep collection independent from trip completion and preserve finalized monetary records.

**Tech Stack:** Existing NestJS/GraphQL code-first, TypeORM/PostgreSQL/PostGIS, Redis/BullMQ, Expo/React Native, Apollo, TypeScript and Jest. No dependency upgrades.

**Spec:** `../specs/2026-10-28-journey-completion-fare-settlement-design.md`, approved by the user on 2026-10-28.

## Global constraints

### Commit verification — 2026-10-29

- User explicitly authorized feature commits and pushes for both existing branches. This does not authorize merging, deployment, application DB migration or restarting user servers.
- Backend: six focused suites passed (29 tests): journey fare, receipt, early dropoff, interruption, booking operations and active-trip authorization/query. `npx tsc --noEmit --incremental false --pretty false` passed.
- Mobile: three focused suites passed (14 tests): booking payment, interruption recovery and push refresh. `npm run typecheck` passed. Interruption recovery requires the persisted `VEHICLE_BREAKDOWN` cause, fetched by the trip detail query.
- Both repository diffs passed `git diff --check`. Native two-device acceptance and application/cloud DB migration remain unperformed; release stays gated. Historical local acceptance is not a fresh acceptance run for these commits.
- Commit dependencies: backend settlement schema/engine precedes backend operation/API integration; mobile consumes those contracts. Apply the additive migration before upgraded backend writers, then integrate mobile. Documentation follows the implementation in each repository.

- Execute inline on both existing `feat/journey-completion-fare-settlement` branches. Do not create another worktree or disturb user servers/unrelated edits. Recheck working state before execution.
- Canonical order: driver confirms "Trả khách" -> atomic ALIGHT/fare finalization -> passenger amount notification -> separate driver "Đã thanh toán" acknowledgment. Passenger has no demo-payment button.
- Exact user-facing copy stays short Vietnamese: "Đã đến điểm trả", "Cần trả", "Chưa thu", "Đã thu", "Đã thanh toán", "Không cần thanh toán".
- Driver rate is the entire passenger share per km. Fixed booked seats enter sharing only at verified BOARD. Preserve existing rounding, published fee snapshots and driver-funded discounts.
- Retained early-dropoff obligations offset only their own saved-route intervals even when uncollected; later bookings share uncovered cost, possibly zero. Do not reprice finalized obligations.
- Physical occupancy and financial coverage are distinct. Revoke GPS at ALIGHT and on terminal interruption, including cache/direct API access.
- Breakdown termination waives onboard bookings entirely and unboarded bookings owe no fare. Preserve all already-alighted finalized obligations, including uncollected ones. Do not infer driver fault.
- Operationally complete trips can finish with "Chưa thu"; receipt can be acknowledged later without reviving the trip.
- No provider integration, wallet/escrow, passenger demo-payment, automatic penalties, automatic refunds, partial-party operations or driver-fee-remittance functionality.
- No remote PostgreSQL tests/migrations, deployments, commits, server restarts or stopping user-owned processes. Keep native acceptance pending until performed.

## Review focus

1. A mobile timeout after server commit: recover the same fare/event/receipt without duplicate collection or notification (Tasks 2, 3, 7).
2. Historical booking is already COMPLETED while the trip continues: retain its past occupancy, release its actual future seats, and deny its GPS access (Tasks 1, 2, 4, 6).
3. Two early exits or BOARD/ALIGHT at the same route occurrence: deterministic serialization, stale-consent rejection, correct shares and no duplicate coverage (Tasks 1, 4).
4. Breakdown races a dropoff/receipt: only authoritative onboard bookings are waived; already-alighted debts survive (Tasks 3, 5).
5. Legacy finalized booking lacks receipt evidence or legacy active trip lacks the new policy: never invent payment or overwrite old prices (Tasks 2, 6, 8).

## File and interface map

All paths below are repository-relative unless prefixed `Backend/` or `Frontend-mobile/`.

Backend additions:

- `src/modules/bookings/engines/journey-fare.types.ts`: shared pure route/money/allocation types.
- `src/modules/bookings/engines/journey-fare.engine.ts`: partitioned historical cost sharing and forward early-coverage calculation.
- `src/modules/bookings/services/journey-fare.service.ts` and `.spec.ts`: batched DB evidence, allocation persistence and per-booking finalization.
- `src/modules/bookings/services/booking-receipt.service.ts` and `.spec.ts`: owner-driver direct-receipt acknowledgment.
- `src/modules/bookings/services/early-dropoff.service.ts` and `.spec.ts`: owner-scoped consent/quote revision and verified early ALIGHT.
- `src/modules/trips/services/trip-interruption.service.ts` and `.spec.ts`: terminal breakdown/waiver transaction.
- `src/modules/bookings/dto/booking-settlement.dto.ts`: code-first settlement and early-quote outputs/inputs.
- `src/modules/bookings/enums/booking-collection-state.enum.ts`: booking-owned receipt display states, separate from lifecycle.
- `src/core/database/migrations/1793232000000-AddBookingFareReceiptsAndCoverage.ts`: additive schema; verify timestamp uniqueness immediately before writing.
- Disposable local PostGIS acceptance was run during development; the environment-specific scratch script was removed after use. No separate Compose stack is retained.

Modify existing booking/trip operations, module registrations, DTO/query/summary/active-query services, booking notifications and relevant existing tests. Exact existing paths are listed per task.

Mobile additions:

- `src/components/booking/booking-payment-card.tsx`: amount/state and owner-driver receipt action.
- `src/hooks/use-booking-receipt.ts`: Apollo mutation, refetch recovery and in-flight suppression.
- `src/components/active-trip/early-dropoff-dialog.tsx`: revision-bound passenger consent/driver confirmation surfaces.
- `src/components/active-trip/trip-interruption-dialog.tsx`: terminal-breakdown confirmation.

Use existing `app/active-trip.tsx`, `app/booking/[id].tsx`, `app/published-trip-detail.tsx`, GraphQL query/mutation files and existing active-trip hooks rather than new checkout routes.

### Task 1: Deterministic interval accounting

**Files:** Create the engine/type files above; extend `src/modules/bookings/engines/finalized-fare.engine.ts` only if shared arithmetic needs extracting. Tests belong in `src/modules/bookings/services/journey-fare.service.spec.ts` under workspace convention, testing the pure engine directly where useful.

**Interfaces:**

- Export `RoutePosition = { tripLegId: string; fraction: string }`, `MoneyText = string` (existing exact decimal precision).
- `JourneyFareInput` contains `legs` (id/order/saved distance geometry fractions/rate), `bookings` (id/seats/original endpoints/discount), ordered `events` (bookingId/type/position/time/order), persisted `coverage` (sourceBookingId/start/end/baseAmount), and `targetBookingId` plus `mode: 'NORMAL' | 'EARLY'` and `exitPosition`.
- `allocateJourneyFare(input: JourneyFareInput): JourneyFareAllocation` returns `baseAmount`, `discountAmount`, `totalAmount`, exact interval assignments and new forward commitments (all monetary values decimal strings); no DB or clocks.
- `applyFarePolicy(baseAmount: MoneyText, discountPercent: MoneyText, feePercent: MoneyText): { discountAmount: MoneyText; totalAmount: MoneyText; platformFee: MoneyText; driverEarnings: MoneyText }` reuses existing integer arithmetic.

- [ ] Write failing cases: two one-seat occupants share 100000 as 50000 each; Y boarding at C contributes nothing to A-C; a two-seat booking gets twice a one-seat booking share; empty/unboarded intervals cost zero.
- [ ] Add regression cases: target normal ALIGHT includes historical COMPLETED occupants; coverage 40000 on cost 100000 leaves two later seats paying 30000 each; unpaid coverage 100000 makes later same-interval fare and fee zero; coverage never leaks after its booked endpoint.
- [ ] Add sequential early exits, same-position ALIGHT before BOARD, loop-occurrence IDs, deterministic rounding and base-cost coverage despite driver-funded discount. Assert allocated historical base plus forward obligations never exceeds the shared cost for any elementary interval.
- [ ] Run `npm test -- --runInBand journey-fare.service.spec.ts` from Backend; confirm new behavior fails before implementation.
- [ ] Implement exact-decimal partition/occupancy/coverage calculation with documented ordering. Do not subtract ordinary historical finalized shares as if they were forward coverage; do not recalculate past assigned amounts when a new participant boards.
- [ ] Rerun focused tests; expected PASS, including 120000 base / 10% fee / no discount -> payable 120000, fee 12000, earnings 108000.

### Task 2: Persist finalization with normal ALIGHT

**Files:** Add migration and `journey-fare.service.ts`; modify `entities/booking.entity.ts`, `services/booking-operation.service.ts`, `services/booking-operation-context.service.ts`, `bookings.module.ts`, `src/modules/trips/services/trip-journey-operation.service.ts`, `src/modules/trips/services/trips.service.ts`, `src/modules/trips/services/trip-operation.service.ts`, `src/modules/trips/entities/trip.entity.ts`; add/extend operation/fare tests under booking services and `trip-journey-operation.service.spec.ts` under trip services.

**Interfaces:**

- `JourneyFareService.finalizeAtAlight(m: EntityManager, bookingId: string, at: Date, exitPosition: RoutePosition, mode: 'NORMAL' | 'EARLY'): Promise<BookingSettlementDto>` consumes Task 1, writes only the target's immutable result and any forward commitments.
- `BookingSettlementDto`: `bookingId`, `fareStatus`, `totalAmount`, `collectionState`, `receiptConfirmedAt`, `exemptionReason`; monetary fields are strings, nullable until finalized. Collection states: `UNFINALIZED`, `UNCONFIRMED`, `RECEIVED`, `NOT_REQUIRED`.
- Preserve existing `alightBooking(bookingId): Boolean` mutation compatibility; mobile reads the authorized booking after success/timeout. Do not change the first driver click into a preview-only action.

- [ ] Write failing tests for atomic ALIGHT/fare/result/review/inbox-outbox persistence and calculation-error rollback; duplicate ALIGHT returns success without new allocations or notifications.
- [ ] Write regression tests for completing one booking while another stays active, whole-trip completion preserving all finalized amounts and allowing positive unconfirmed collection.
- [ ] Run `npm test -- --runInBand booking-operation.service.spec.ts journey-fare.service.spec.ts trip-journey-operation.service.spec.ts`; confirm relevant failures.
- [ ] Add nullable receipt metadata (`receipt_confirmed_at`, `receipt_confirmed_by`, `receipt_confirmed_amount`), explicit `no_payment_reason`, exact per-interval allocation/forward-coverage records, early-consent storage and nullable trip `journey_fare_policy_version`; add bounded unpaid-report metadata consumed in Task 3. Use composite ownership constraints, interval-bound checks, one allocation/receipt identity and indexed trip/booking relationships. Preserve current original route intervals; actual exit is separate evidence.
- [ ] Mark newly published trips with the new policy version. Preserve legacy completed amounts and unknown receipts. For preexisting IN_PROGRESS trips lacking policy version, retain legacy pricing until completion and expose `supportsDropoffSettlement=false`; do not mix old and new allocators. Existing trips not yet started may adopt the new version only at start after validating there are no BOARD/ALIGHT records. Surface this compatibility decision in active/detail projections.
- [ ] Implement trip-first/booking-order locks; persist ALIGHT and Task 1 assignments in one transaction. Set target booking COMPLETED/fare FINALIZED; keep other active bookings operational. Use finalized states independently of payment. Whole-trip completion aggregates instead of invoking the old whole-trip allocator on policy-versioned trips.
- [ ] Run tests again; expected PASS. Do not run migration against application/cloud DB. Local schema acceptance is Task 8.

### Task 3: Owner-driver receipt acknowledgment

**Files:** Create receipt service/enum/settlement DTO; modify `booking-operations.resolver.ts`, `bookings.module.ts`, `events/booking-event.constants.ts` and owning notification content; test `services/booking-receipt.service.spec.ts`.

**Interfaces:**

- `BookingReceiptService.confirm(actorId: string, bookingId: string): Promise<BookingSettlementDto>` uses JWT actor and stored immutable amount; no client-supplied user/amount.
- Add GraphQL `confirmBookingReceipt(bookingId: ID!): BookingSettlementDto!` guarded by existing JWT authentication.
- `BookingReceiptService.reportUnpaid(actorId: string, bookingId: string, note?: string): Promise<BookingSettlementDto>` and GraphQL `reportBookingUnpaid(bookingId: ID!, note: String)` record an owner-driver report for an already ALIGHTed positive finalized fare without changing its amount or implying fault. Store report actor/time and optional bounded note; duplicate report is idempotent. Receipt confirmation resolves its outstanding display while retaining audit evidence.
- `collectionState` is derived from fare/no-payment reason/receipt metadata, not from booking or trip status. Legacy finalized amounts without receipt evidence stay unconfirmed, never backfilled as received.

- [ ] Write failing tests: correct owner acknowledges positive finalized ALIGHTed fare while trip IN_PROGRESS or COMPLETED; passenger/other driver cannot; no ALIGHT, unfinalized, zero and waived bookings cannot fabricate a positive receipt.
- [ ] Add retry/race tests: concurrent acknowledgments retain one actor/time/amount and one notice; receipt after trip completion does not write ALIGHT, alter fare or restore GPS. A timeout retry returns the persisted result. An unpaid report cannot waive debt, block ALIGHT/completion, be filed by another actor or survive as an outstanding warning after actual receipt is acknowledged.
- [ ] Run `npm test -- --runInBand booking-receipt.service.spec.ts`; verify failure, then implement the minimal transaction with trip-first locks and idempotent receipt evidence.
- [ ] Persist both parties' receipt notices with business state and outbox, then enqueue after commit. No provider call, partial-payment model or passenger paid button. Owner-driver unpaid reports remain optional, separate from the default absence of a receipt. Keep full acknowledgement separate from nonpayment reporting; unconfirmed alone implies neither dispute nor fault.
- [ ] Rerun focused tests; expected PASS. Verify notification body uses the acknowledged amount and does not imply external bank verification.

### Task 4: Consented early exit and forward coverage

**Files:** Create early-dropoff service; extend settlement DTOs/resolver; modify booking operation context, command/capacity and active-itinerary/query services where actual-exit semantics apply. Tests under booking services and existing trip active-query services.

**Interfaces:**

- `EarlyDropoffService.propose(actorId: string, bookingId: string, point: { latitude: number; longitude: number }, reason?: string): Promise<EarlyDropoffQuoteDto>` permits either booking party, validates/projects point onto the correct saved-route occurrence server-side.
- Quote fields: `id`, `bookingId`, `revision`, `position: RoutePosition`, `totalAmount`, `remainingObligationAmount`, `passengerAccepted: boolean`.
- `accept(actorId: string, quoteId: string, revision: string): Promise<EarlyDropoffQuoteDto>` is passenger-owner only.
- `complete(actorId: string, quoteId: string, revision: string): Promise<BookingSettlementDto>` is driver-owner only; atomically verifies accepted current quote, actual nearby exit, Task 2 finalization in EARLY mode and persisted ALIGHT.
- Add corresponding GraphQL mutations with typed validation. No code/consent bypass or post-publication itinerary edits.

- [ ] Write failing tests for wrong passenger/driver, stale amount/point/revision, unboarded/terminal booking, unresolvable loop position and missing consent. GPS proximity/quality remains server-authoritative.
- [ ] Add trip-serialized simultaneous early exit and BOARD/early-exit tests: stale consent requires reconfirmation; duplicate completion writes no second coverage. Already-finalized normal history remains unchanged.
- [ ] Run `npm test -- --runInBand early-dropoff.service.spec.ts journey-fare.service.spec.ts active-trip-query.service.spec.ts`; verify expected new failures.
- [ ] Implement quote/revision provenance and explicit acceptance. Reuse immutable policy/route snapshots; invalidate quote when relevant inputs change rather than introducing a new arbitrary time setting. Store actual exit independently of original booked route. Validate exit lies between the verified BOARD occurrence and original dropoff and does not silently skip unresolved earlier service points.
- [ ] Persist forward base obligations and use them even while receipt is unconfirmed. Update physical seat capacity and remaining milestones to end at actual exit, without counting financial obligations as passengers; no new bookings after start. Revoke GPS via authoritative ALIGHT across caches/direct reads.
- [ ] Rerun focused tests; expected PASS. Assert Y remains free on a fully covered interval even if X is unpaid; X never receives an automatic refund because Y boards later.

### Task 5: Terminal breakdown and waiver

**Files:** Create interruption service/test; modify `trips.module.ts`, trip operation resolver, owning trip/booking reason constants, notification content, active query and location guards.

**Interfaces:**

- `TripInterruptionService.breakdown(actorId: string, tripId: string, explanation?: string): Promise<boolean>` terminates the owner driver's active trip; record server time and available validated saved-route/GPS evidence, distinguishing unavailable evidence rather than inventing it.
- Add GraphQL `interruptTripForBreakdown(tripId: ID!, explanation: String): Boolean!`. Use existing TripStatus.CANCELLED with owning breakdown cause and explicit exemption evidence.

- [ ] Write failing tests: onboard booking is waived including traveled amount; unboarded booking owes zero; previously ALIGHTed finalized booking remains unchanged whether paid or unconfirmed; no automatic refund, fault/strike or normal-ALIGHT review invitation.
- [ ] Add races against ALIGHT/receipt: same trip lock determines whether service ended before interruption. Duplicate breakdown is a no-op; unauthorized/nonactive calls fail without modifying other trips. Active direct/cache location reads revoke immediately.
- [ ] Run `npm test -- --runInBand trip-interruption.service.spec.ts booking-receipt.service.spec.ts active-trip-query.service.spec.ts`; verify failures.
- [ ] Implement transaction terminating trip and actionable bookings with explicit reasons; onboard waived base/payable/fee/earnings become zero and NOT_REQUIRED, with no fabricated receipt. Preserve all already-alighted snapshots and obligations, including forward coverage.
- [ ] Persist both parties' notifications/inbox/outbox in that transaction. Invalidate boarding-code/access state and enqueue delivery after commit with existing recovery semantics. Do not create a temporary-repair/resumption workflow.
- [ ] Rerun focused tests; expected PASS, including stale clients trying receipt or ALIGHT after the terminal action.

### Task 6: Authorized read projections and compact summaries

**Files:** Modify `dto/booking.dto.ts`, `dto/driver-trip-summary.dto.ts`, `services/booking-query.service.ts`, `services/driver-trip-summary.service.ts`, `src/modules/trips/dto/active-trip.dto.ts`, active trip query/itinerary/action-policy services, and their focused service tests. Update `src/schema.gql` through the normal local code-first schema generation path only; preserve unrelated changes.

**Interfaces:**

- Booking output includes settlement fields from Task 2 plus `supportsDropoffSettlement`; no new client-computed authoritative amounts.
- Driver summary adds exact-string `collectedAmount` and `uncollectedAmount` alongside finalized total/fee/earnings. Collected includes only verified positive acknowledgments; zero/waived are never receipts.
- Active owner-driver read includes finalized uncollected booking IDs/amounts needed for post-ALIGHT receipt actions even when those bookings are no longer active milestones. Paginated driver booking history remains reachable after trip completion.

- [ ] Write failing tests for passenger/owner visibility and outsider denial, uncollected/collected/zero/waived totals, retained completed history, active trip with some completed bookings and legacy rows with no receipt evidence.
- [ ] Run `npm test -- --runInBand booking-query.service.spec.ts driver-trip-summary.service.spec.ts active-trip-query.service.spec.ts`; verify failures.
- [ ] Extend batched SQL projections and summary aggregation. Never infer receipt from finalized total, status or a cleared active list. Keep driver-only financial totals/other passenger details off passenger projections. Do not expose contributor identities through coverage.
- [ ] Preserve historical interval display without restoring completed passengers as active GPS viewers or consuming future seats after early exit. Keep existing owner-only all-passenger map data independent from list pagination.
- [ ] Rerun focused tests and `npx tsc --noEmit --incremental false --pretty false` from Backend; expected PASS/exit 0. Confirm no unbounded per-booking DB loop in read projections.

### Task 7: Mobile dropoff, receipt and exceptional flows

**Files:** Create the four mobile component/hook files in the map; modify `app/active-trip.tsx`, `app/booking/[id].tsx`, `app/published-trip-detail.tsx`, `src/components/active-trip/driver-journey-actions.tsx`, `src/components/booking/booking-detail-summary.tsx`, driver booking items, `src/hooks/use-active-trip.ts`, `src/hooks/use-trip-completion.ts`, `src/types/booking-api.ts`, `src/types/active-trip.ts`, `src/types/driver-trip-summary.ts`, `src/graphql/queries/booking.queries.ts`, `src/graphql/queries/active-trip.queries.ts`, `src/graphql/mutations/journey.mutations.ts`. Preserve existing push/review draft behavior.

**Interfaces:**

- `useBookingReceipt(bookingId: string): { confirm: () => Promise<void>; pending: boolean; error: string | null }` calls Task 3; errors and uncertain outcomes trigger authorized refetch, not optimistic received state.
- `BookingPaymentCard({ booking, isOwnerDriver, onReceived, pending })` renders server amount/state. Driver button "Đã thanh toán" sits beside "Chưa thu"; passenger has no receipt-confirmation action. Offer the secondary "Báo chưa thanh toán" action only to the owner driver, calling Task 3 without inventing a payment or restoring tracking.
- Early-dropoff dialog consumes Task 4 quote/revision and explicit passenger acceptance, then driver completion. Breakdown dialog calls Task 5 and closes only after authoritative terminal state.

- [ ] Add meaningful failing regressions in `src/__tests__/booking-payment.test.tsx` and existing `trip-completion.test.tsx`, `booking-detail-screen.test.tsx`, `active-trip-tracking.test.tsx`: ALIGHT shows finalized passenger amount immediately, ends tracking, then independent owner-only receipt; completed trip receipt remains reachable.
- [ ] Add quote revision/consent, zero-booking no fake receipt, unpaid-report preservation/resolution, timeout-after-commit recovery, breakdown waiver/preserved prior fare and legacy capability cases. Assert no passenger demo button and no new standby/empty-list polling.
- [ ] Run `npm test -- --runInBand booking-payment.test.tsx trip-completion.test.tsx booking-detail-screen.test.tsx active-trip-tracking.test.tsx`; verify new behavior fails.
- [ ] Implement Task 2 ALIGHT -> authorized amount UI immediately, not payment-before-ALIGHT. Refresh existing Apollo booking/driver summaries and relevant visible active queries on receipt and matching push. Remove the old copy claiming fares only finalize at whole-trip completion.
- [ ] Add early-consent/breakdown surfaces and compact summary labels; use explicit zero condition, not JS truthiness. Retain default shared sheets/maps, route reuse, foreground tracking and server-driven actions. Offer legacy capability fallback without pretending settlement has been migrated.
- [ ] Prefer the dropoff amount notice over a simultaneous auto-review dialog; preserve invitations/drafts for later foreground display. Receipt errors never restore tracking or change ALIGHT.
- [ ] Rerun tests, `npm run typecheck`, and `npm run lint` from Frontend-mobile; expected PASS/exit 0. Use targeted lint on changed files if existing unrelated baseline failures are identified and report them precisely.

### Task 8: Local acceptance, rollout safety and review handoff

**Files:** Use disposable local acceptance fixtures during development; do not retain environment-specific scratch scripts. Update affected master contexts, `Backend/docs/database-schema-and-upgrade.md`, `Backend/docs/system-settings-catalog.md` and concise AGENTS summaries; do not maintain a feature diary.

**Interfaces:** Development acceptance uses only an explicit disposable local PostGIS target, refuses non-loopback hosts and does not load application cloud DB credentials. The one-off script was removed after verification; this is a historical check, not a retained runnable test. No messaging Compose stack.

- [ ] Run additive migration acceptance on a disposable local DB: legacy finalized amounts/unknown receipts preserved; constraint failures roll back; unrelated administrator settings unchanged. Validate upgrade ordering and that mixed old/new writer rollout is prevented.
- [ ] Exercise real transactions with two DB connections: simultaneous ALIGHT/BOARD, two early exits and breakdown/receipt. Assert one authoritative outcome and no duplicate allocations/outbox rows. A service mock alone is insufficient evidence of lock correctness.
- [ ] Exercise normal fare finalization/receipt and whole completion; fully/partially covered later passengers; unpaid early obligation; completed uncollected acknowledgment; breakdown preserving already-alighted unpaid booking. Assert the documented exact amounts.
- [ ] Run the focused backend service regression set from Tasks 1-6 and Backend TypeScript check once; run mobile focused tests/typecheck/lint from Task 7 once. Broaden only for new failures or major uncovered workflows. Do not run the remote full suite.
- [ ] Perform two-emulator native acceptance when devices are available using user-owned running apps: driver ALIGHT -> passenger persisted amount notification -> tracking stops -> driver receipt updates passenger; receipt from history; zero booking; stale consent; breakdown. Do not restart user servers. If devices are unavailable, explicitly report native acceptance as unperformed and keep release gated.
- [ ] Review ownership/state races, historical occupancy, exact allocation conservation, idempotency, query count/lock scope and Vietnamese labels. Record actionable issues as Critical/Important/Minor with file/line, impact and remedy; also identify sound patterns. Fix relevant issues before claiming readiness.
- [ ] Run `git diff --check` in both repos and inspect only this feature's diff. Update design/plan status with actual verification evidence, preserving unrelated edits. Prepare reviewable changes; stop before commit/push/deploy without explicit authorization.

## Dependencies, delivery and merge order

Tasks 1 -> 2 -> 3 are the core booking settlement path. Task 4 depends on 1/2; Task 5 depends on the same authoritative state/receipt contracts. Task 6 integrates all backend outcomes; Task 7 consumes 2-6. Task 8 validates the whole workflow. Execute sequentially inline.

Keep backend changes reviewable by behavior: interval accounting/persistence, direct receipt/normal dropoff, early-dropoff coverage, breakdown, authorized projections. Mobile depends on those GraphQL contracts. If later authorized to commit, use separate Conventional Commits per verifiable feature and explain dependency order; this plan is not commit authorization.

Deploy additive migration first, then compatible backend writers, then mobile. No rollout until disposable local acceptance and required native acceptance pass. Existing policy-versionless active trips follow the legacy path until completion; new policy cannot be partially enabled on their already-recorded operations.

## Plan self-review

Spec coverage: ordinary flow/state separation -> Tasks 2/3/6/7; formulas/rounding -> Task 1; early consent/coverage -> Task 4; zero/discount/fee -> Tasks 1/3/6/7; breakdown -> Task 5; whole completion -> Tasks 2/6/7; authorization/recovery/migration -> Tasks 2-8; concise copy/reviews -> Task 7; acceptance -> Task 8. Deferred remittance/providers/disputes/partial payments remain excluded.

Interface consistency: RoutePosition and monetary strings come from Task 1; BookingSettlementDto and collection states from Tasks 2/3; Tasks 4-7 consume those exact contracts. Compatibility flag is projected in Task 6 and consumed in Task 7. Each of the five Review Focus cases has owning tests above.

No runtime test has been executed while writing this plan. Expected commands/results are implementation instructions, not a claim of passing tests. The user must review this plan before inline implementation starts.
