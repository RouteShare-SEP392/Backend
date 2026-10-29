# Driver next-stop and reviews — execution ledger

Approved scope: Tasks 1–4 of `2026-10-25-driver-next-stop-and-reviews-plan.md`, inline on the existing feature branches. No commit or push authorized/performed. Existing passenger-marker work was preserved.

## Implemented

- Task 1: authenticated arrival, booking-bound four-digit strict Redis codes, BOARD, reported absence, ALIGHT, rest arrival/departure and completion. Trip-then-booking locks serialize competing commands. Inbox rows commit with operational state; push follows commit. Server supplies next milestone, allowed actions and blocked reasons; unresolved pickups stay visible.
- Task 2: compact driver next-stop actions, code dialog, request badge, passenger pre/post-BOARD presentation and saved remaining segment. ALIGHT revokes active reads and takes the passenger back to booking detail. No Directions calls or browser feature was introduced.
- Task 3: persistent owner-authorized reviews/invitations, explicit 1–5 stars, role-specific allowlisted feedback, 500-character optional comments and atomic batches of at most 50 individually rated booking holders. Retries deduplicate; conflicting edits fail. Existing review tables/enums and historical rows are preserved. Mutation acknowledgments return Boolean; the UI reloads authoritative query state.
- Task 4: optional passenger review modal after ALIGHT, later manual entry, Home invitations, and one driver list after completion. Acknowledgment follows display; current-session suppression handles acknowledgment failure. Unrated passengers are skipped. Completed-trip history retains its passengers and finalized cost summary.
- Confirmed fee policy: default 10% per booking via `platformFeePercent`, snapshotted on publishing. Existing unsnapshotted trips receive initial 10%; later settings do not rewrite them. Fee is deducted from driver settlement, never added again to the passenger charge. Master contexts/settings catalog updated.
- Final fares allocate only BOARDed booked seats across their fixed partial intervals with deterministic, conserved rounding. Absence has zero journey charge. Finalization does not mark payments paid.
- New GPS evidence expires after 30 days unless held; bounded lifecycle cleanup removes coordinates while preserving operation milestones. Unclassified legacy evidence is not silently erased.

## Verification

- Backend: 72 focused assertions across 11 suites passed; the owning notification suite then passed with affected operation/summary regressions (13 assertions, overlapping prior suites).
- Mobile: active map/action regressions passed (9 assertions); updated booking-detail and driver-operations integration tests passed (3 assertions).
- BE/FE TypeScript passed; final lint/typecheck recorded below when finished.
- Isolated PostgreSQL/PostGIS + Redis acceptance passed on fresh and legacy schemas: leading-zero code and failed-guess budget, rollback without code consumption, idempotency, concurrent BOARD/absence, ordered rest/ALIGHT/completion, absent zero charge, conserved fares and 10% snapshot despite a changed setting, review ownership/batch rollback/deduplication, GPS revocation and evidence hold.
- Temporary containers were removed. No application/cloud database migration was run. No user FE/BE process was stopped.

## Remaining release gate

Native two-emulator acceptance is not performed. Production start remains blocked. Apply migration `1793068800000-AddJourneyOperationsAndReviews` to the intended development database before using the dependent mobile queries (`npm run migration:run` in Backend, run by the database owner).

On two emulators, verify the real camera/pins and sheet, driver arrival/code entry, passenger BOARD presentation, ALIGHT invitation and tracking removal, offline/reopen invitation, request badge without sheet expansion, and completion/per-person ratings. These native checks are distinct from mocked component tests and local server acceptance.

Final verification: BE/FE TypeScript and diff whitespace checks passed. Native acceptance remains outstanding; no deployment, application DB migration, commit or push performed.
Final mobile ESLint: clean after removing duplicate type imports. Interactive rating targets are at least 44 pixels.
