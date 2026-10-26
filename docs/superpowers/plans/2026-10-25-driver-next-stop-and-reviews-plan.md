# Driver Next-Stop Actions and Journey Reviews Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline. No subagents or automatic commits/pushes.

**Goal:** Guide drivers through ordered, verified pickup/dropoff actions and offer optional, server-persisted journey reviews to both roles.

**Architecture:** Complete the already-approved operational services first, then add a small reviews module and mobile forms. PostgreSQL owns journey/review/invitation state; Redis only owns transient boarding codes and limits. The existing native map/sheet and RatingPicker remain the UI foundation.

**Tech Stack:** NestJS code-first GraphQL, TypeORM/PostgreSQL, Redis/BullMQ, Expo/React Native, Apollo and MapLibre.

**Spec:** `Backend/docs/superpowers/specs/2026-10-25-driver-next-stop-and-reviews-design.md`.
**Dependency plan:** `Backend/docs/superpowers/plans/2026-10-22-active-trip-operations-plan.md`, Tasks 6–9. Read it rather than reimplementing its work.

## Global constraints

- Preserve unrelated publishing/map work on feat/* branches. The user runs FE/BE. No cloud DB test runs or new infrastructure stack.
- Driver view uses local GPS dot, never a duplicate vehicle icon. Passenger vehicle tracking is separate. Saved route order owns the active task; inspecting another point does not reorder it.
- Whole booking uses fixed booked seats. Code is four decimal digits including leading zeroes, with five failed guesses per five minutes. PostgreSQL state resolves cancellation/BOARD races; Redis loss cannot bypass verification.
- No automatic BOARD/ALIGHT from proximity. Require owner authorization, correct current task, fresh usable GPS and booked-point proximity. Same-point dropoffs precede pickups that need the seats.
- Passenger review becomes eligible at verified ALIGHT, without payment or whole-trip completion. Driver reviews eligible journey holders individually after trip completion. Canceled/absent bookings do not qualify.
- One review per booking/reviewer, targeting the booking holder account for grouped passengers. Explicit 1–5 stars; optional quick feedback/comment; no preset praise or stars. One batch send skips unrated entries.
- Prompt at most once per booking automatically, with later manual access after "Để sau"; persisted acknowledgment is separate from fetching invitations. Do not show review modals over another critical action.
- Vietnamese UI; English docs. No Web changes, review moderation project, penalties, payments or unrelated refactoring. Keep production start blocked until full operational acceptance is complete.

## Review focus

1. Operation outcome lost over the network: refetch authoritative state rather than duplicating boarding/dropoff/reviews (Tasks 1, 3).
2. Same coordinates on different route occurrences: do not offer the wrong booking or block a required same-point ALIGHT (Tasks 1, 2).
3. Grouped seats and repeated holder account: reviews remain per booking, not per unnamed companion or arbitrary user (Task 3).
4. Offline/reinstalled/switched-account clients: review invitations recover without repeatedly prompting or leaking former-user data (Tasks 3, 4).
5. Partial driver form and failed batch: never assign stars to unrated people or discard entered values (Tasks 3, 4).

## Task 1: Complete operational prerequisites

**Files/interfaces:** follow Tasks 6–9 of the dependency plan: booking-operation.service.ts (`arrive`, `board`, `reportAbsence`, `alight`), boarding-code.service.ts (`getOrIssue`), trip-operation.service.ts (`complete`), their owning DTOs/resolvers/modules and migrations. Keep existing signatures and operation-event uniqueness. Audit actual schema/migration history before adding tables; never treat master DBML as deployed DDL.

- [ ] Add the dependency plan's focused failing tests for authorization, state/proximity, code guessing/reissue, cancellation/BOARD race, same-point actions, absent zero charge and conserved booked-seat final fares.
- [ ] Observe the expected failures; implement those services and fixed-route event persistence under trip-then-booking locks. Persist operational notices with state, push after commit; invalidate GPS/code access on terminal state/ALIGHT.
- [ ] Extend ActiveTripView with operation state and an explicit server-computed next actionable booking/group. Retain unresolved pickups rather than dropping them simply because route progress is past their coordinate. Return allowed actions plus Vietnamese blocked reasons; do not let UI choose business ordering.
- [ ] Run focused operation/capacity/cost tests and local migration checks. No review UI is enabled before the required events exist. Native acceptance remains separate from unit checks.

## Task 2: Driver next-stop UI and passenger boarded state

**Files:** modify `Frontend-mobile/src/components/active-trip/active-trip-sheet.tsx`, active-trip-map.tsx, use-active-trip.ts, types/active-trip.ts and typed GraphQL documents; create `next-stop-card.tsx`, `booking-operation-actions.tsx`, `boarding-code-entry.tsx` under components/active-trip. Extend active-trip screen integration tests.

**Interfaces:** hook methods consume Task 1 commands and return server state/errors; `NextStopCard` receives the server action group; `BookingOperationActions` receives one booking and its server permissions. No derived local BOARD flag.

- [ ] Write failing interaction regressions: arrive -> code -> BOARD; ALIGHT only for onboard booking; response retry does not advance twice; marker inspection preserves next task; grouped ALIGHT precedes BOARD; new-request badge does not auto-open the sheet.
- [ ] Implement compact next-stop card with customer, booked seats, address, distance, appointment and ETA; expanded ordered groups expose individual stopped-vehicle actions. Keep map readable, touch targets >=44 pixels and keyboard/code entry separate from the collapsed navigation view.
- [ ] Reflect server BOARD in passenger title/remaining segment and remove redundant completed pickup/own GPS overlay only then. After ALIGHT, revoke location access and render a booking summary instead of a forbidden tracking screen.
- [ ] Run the focused screen tests and typecheck once after meaningful edits. Native two-emulator acceptance checks actual marker/camera/sheet visibility and input, not only mocked prop forwarding.

## Task 3: Authorized reviews and once-only invitations

**Files:** create `Backend/src/modules/reviews/reviews.module.ts`, reviews.resolver.ts, `services/journey-review.service.ts`, `services/review-invitation.service.ts`, focused service tests, typed input/output DTOs and entities/migration; register the module in app.module.ts. Integrate invitation creation into verified ALIGHT/trip completion without adding a separate messaging subsystem.

**Interfaces:** `submitPassengerReview(userId, input: {bookingId,rating,feedbackCodes?,comment?}): Promise<JourneyReview>`; `submitDriverReviews(userId, tripId, entries: ReviewEntry[]): Promise<JourneyReview[]>`; `listInvitations(userId): Promise<ReviewInvitation[]>`; `acknowledgeInvitation(userId, invitationId): Promise<void>`; `getBookingReviewState(userId, bookingId): Promise<ReviewState>`.

- [ ] Add failing tests: stranger denied, passenger ALIGHT eligibility before trip completion, driver denied before completion, never-boarded/canceled/absent excluded, explicit stars only, per-booking-holder target derived from server, duplicate retry and acknowledgment isolation.
- [ ] Inspect deployed-table contracts through local schema/migrations. Reuse or add reviews with unique (booking_id, reviewer_id); preserve historical rows. Add minimal invitation/acknowledgment storage with stable recipient/booking uniqueness. Do not add a new public review-listing or moderation API.
- [ ] Keep review input bound to booking, never client-selected reviewer/reviewee. Validate role-specific feedback codes against a static catalog and bound optional comment to 500 characters (implementation default); store codes separately from free text. Updating an existing review is outside this first API: identical retries return it; conflicting reuse returns a safe conflict without silently overwriting.
- [ ] Batch driver submission contains only explicitly rated entries; reject invalid entries atomically and preserve retry safety with existing identical submissions. Use a maximum of 50 entries per request (implementation default); larger UI forms submit deliberate chunks and report their saved/unsaved status without losing drafts. Keep aggregates scoped to actual stored reviews and update existing user role ratings transactionally if those aggregates are consumed.
- [ ] Persist invitations with ALIGHT/completion; retain an invitation when its recipient is offline. Fetching does not acknowledge. Acknowledge only after actual display or explicit dismissal/submission, and reopen manually from booking detail without another automatic prompt. If acknowledgment fails, suppress duplicate prompts within the current session and retry acknowledgment; server cannot promise exactly-once display across a network failure.
- [ ] Run focused review/invitation tests and local migration checks. Preserve trip/booking/payment state and existing notifications when reviews fail.

## Task 4: Optional passenger popup and per-passenger driver form

**Files:** create `Frontend-mobile/src/components/reviews/passenger-review-sheet.tsx`, driver-review-list.tsx, review-entry.tsx; `src/hooks/use-review-invitations.ts`, `src/constants/review-feedback.ts`, typed review GraphQL queries/mutations and models. Reuse components/booking/rating-picker.tsx; modify active-trip completion/booking detail/Home integration only where needed. Add focused review-flow tests.

**Interfaces:** forms call Task 3 APIs. `useReviewInvitations` owns authorized server invitations, in-session suppression and acknowledgment retries; it never sets ratings in the legacy local booking store. Reuse server feedback codes with Vietnamese labels (no client-supplied identity).

- [ ] Write failing tests: no preselected stars, multi-select suggestions, optional text/skip, passenger prompt after server ALIGHT, offline later invitation, no repeat after "Để sau", account switch cleanup, driver distinct ratings and skipped unrated entries.
- [ ] Implement passenger optional sheet, acknowledged only on display, with manual booking-detail entry afterward. Defer while login/another modal/critical operational task is active. Do not repeatedly interrupt driving/navigation on notification/refetch events.
- [ ] Implement one driver list after completed trip, each booking holder and booked seats shown separately. One send action submits rated rows; retain field values on failure and mark already-saved rows on chunked retry. No hidden common rating or companion-person forms.
- [ ] Run focused form/invitation/active-screen regressions, mobile typecheck and touched-file lint. Verify native popup timing, safe-area/keyboard behavior and list scrolling on two devices.

## Handoff and verification

Use existing approved local Jest commands with --runTestsByPath and writable cache; do not run remote database suites. Add regressions before implementation, observe failure, implement minimally and verify green. Run BE/FE typecheck at slice boundaries; broaden checks only for newly exposed failures.

Complete Tasks 1–2 for end-to-end operational acceptance before enabling Tasks 3–4 invitations. Review API work may be prepared behind eligibility checks independently, but do not fake ALIGHT/completion to demonstrate UI. Keep production start blocked until real trip completion is usable and acceptance passes.

Update master context and settings catalog when consumers change; no new settings are required solely for static feedback phrases. Present verified feature groups for user review. Commit/push only with explicit authorization, Backend migrations/API before dependent mobile rollout.

Self-review: dependency-plan Tasks 6–9 cover operational storage/costs; this plan adds contextual sequencing and reviews without duplicating those contracts. Review invitation acknowledgment does not claim impossible exactly-once UI delivery. The 500-character comment and 50-entry batch bounds are explicitly proposed implementation defaults for plan review.
