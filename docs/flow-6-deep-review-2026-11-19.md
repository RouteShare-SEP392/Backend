# Flow 6 deep review — 19 November 2026

Scope: source review, approved fixes and focused unit checks. No remote SQL writes or worker restarts were performed for these fixes.

## Resolution — 19 November 2026

Subsequent runtime verification: see `flow-6-runtime-smoke-2026-11-19.md`. Backend was restarted; live GraphQL/DB reads, native low-star validation, "Để sau" acknowledgment/relaunch suppression and native sent history passed. No review submission or seed/migration was performed. This supersedes the pre-runtime server status below.

All four important findings and the three minor code gaps below are fixed in source:

- Submission, opportunity and invitation eligibility preserve authoritative BOARD/ALIGHT for legacy CONFIRMED bookings; v2 still requires COMPLETED. No historical booking/fare state is rewritten. Driver Trip completion remains mandatory.
- Displayed invitation IDs persist per recipient/device. Recovery suppresses remembered prompts and retries acknowledgment once per received result/mount, with cancellation guarding stale account work. Driver acknowledgments can retry on later results after failures. No polling loop is introduced.
- Driver submission validates shared star/comment rules. Committed reviews remain reported as saved when candidate refresh fails; submission failures retain drafts.
- Optional invitations are enabled in v2 booking details independently of payment. Driver invitation buttons use shared accessible controls.
- Query/ack IDs use UUID pipes with Vietnamese bad-request messages. Optional booking-scoped invitations are filtered in SQL before LIMIT 20.
- Updated both master contexts and AGENTS summaries to remove the contradictory blanket COMPLETED requirement.

Latest focused verification: Backend 5 suites / 28 tests passed; mobile 4 suites / 22 tests passed. Mobile TypeScript and focused ESLint passed. Backend build passed before the latest test-only additions.

Added regressions cover legacy ALIGHT without booking writes, saved mutation/failed refresh, durable suppression, failed recovery retry, recipient-scoped suppression and SQL booking filtering before the limit. SQL-shape assertions and mocked transactions do not prove actual PostgreSQL execution/locking or native two-account isolation.

Remaining acceptance limits: no actual ALIGHT-to-review native submission, live penetration test, isolated PostGIS demo seed or concurrency/rollback acceptance was completed. Persistence is best effort when native storage fails; uninstall/storage loss combined with failed server acknowledgment cannot guarantee once-only prompts. Backend API/schema must precede dependent mobile rollout; the existing running server has not been restarted for these changes.

The findings and initial test counts below are retained as the original audit, not the current unresolved state.

## Important findings

1. Legacy ALIGHT eligibility regression: `booking-operation.service.ts:148-164` creates the passenger invitation at ALIGHT but completes the booking only for fare-policy v2. Legacy bookings remain CONFIRMED until `trip-journey-operation.service.ts:141-147` calls FinalizedFareService. ReviewsService now requires COMPLETED everywhere. Therefore legacy passengers cannot review immediately after ALIGHT. Remedy: explicitly preserve event-authoritative legacy eligibility while retaining v2 completion checks, or separate operational completion from legacy fare finalization without losing CONFIRMED historical occupancy. Do not simply mark legacy bookings COMPLETED; existing finalization selects CONFIRMED rows.

2. Repeat invitation after acknowledgment failure: `review-invitation-host.tsx:34-46` marks invitations in a module-local Set and swallows failed acknowledgment. Relaunch/reinstall loses that Set while server rows remain unacknowledged; "Để sau" may prompt again. `use-trip-reviews.ts:31-39` has the same best-effort acknowledgment boundary. Remedy: authenticated recipient-bound acknowledgment recovery with durable local pending state and bounded retries; do not block journey completion.

3. Saved driver review can be reported as submission failure: `use-trip-reviews.ts:69-78` places mutation success, draft clearing and candidate refetch in the same try/catch. A refetch failure after a successful commit sets a submission error even though reviews are saved and drafts cleared. Remedy: separate mutation and refresh outcomes; preserve success, expose retry for refreshing candidates.

4. Passenger popup suppressed on v2 booking detail: `app/booking/[id].tsx:105-110` passes autoInvite=false for supportsDropoffSettlement bookings. Manual review remains available and Home can invite, but the current booking detail does not automatically invite immediately after ALIGHT. Remedy: confirm intended product presentation; enable optional invitation independently of payment if the approved immediate popup is required.

## Minor / acceptance gaps

- Driver draft validation only checks truthy rating and missing low-star reason, not shared canSubmitReview bounds; actual RatingPicker and maxLength constrain normal input and Backend validation remains authoritative.
- GraphQL ID query/ack arguments are not UUID-validated (unlike mutation DTOs); malformed IDs can reach PostgreSQL and produce generic masked errors. Add boundary validation for clearer expected rejections.
- Invitation cap 20 plus client-side booking filtering can hide a booking-specific auto-popup behind older invitations. Manual bookingState entry still works.
- Existing mock-based tests do not establish actual PostgreSQL locking/rollback/concurrent replay behavior, persisted invitation recovery, two-account native isolation or end-to-end ALIGHT-to-review experience.

## Sound patterns

- JWT actor derivation, ownership checks before writes; review uniqueness per booking/reviewer.
- Trip/booking locks, sorted reviewee locks and transaction-scoped write/aggregate/ack.
- Role-specific rating recomputation, request-scoped review-count batching, owner-only cursor-paginated sent history.
- Optional reviews, explicit stars, low-star trimmed reasons, per-booking driver drafts and skip-unrated submission.
- Current v2 ALIGHT completion and invitation commit together; canceled/absent cases fail state/event eligibility.

## Rerun results

- Backend review/security/history/counts: 4 suites / 22 tests passed.
- Mobile review rules/invitation/history/trip completion: 4 suites / 18 tests passed.

Passing tests do not invalidate the findings: missing legacy-state and failed-ack/refetch scenarios are not covered by the current focused suites. Do not claim comprehensive pentest, demo SQL readiness or native acceptance.
