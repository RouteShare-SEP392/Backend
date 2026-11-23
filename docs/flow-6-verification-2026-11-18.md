# Flow 6 verification — 18 November 2026

## Superseding update — 19 November 2026

- See `flow-6-deep-review-2026-11-19.md` for approved fixes and current acceptance limits. Legacy CONFIRMED bookings qualify after authoritative BOARD/ALIGHT without rewriting fare inputs; v2 requires COMPLETED. Driver still requires Trip COMPLETED.
- Latest focused results: Backend 5 suites / 28 tests; mobile 4 suites / 22 tests; mobile TypeScript and focused ESLint passed. Backend build passed. These checks are local and mocked, not a full live pentest/native acceptance.
- Earlier runtime blockers below are historical: dependencies were restored, Metro and the Android emulator were started, and Backend was started with explicit user approval using the existing Azure configuration. GraphQL responded HTTP 200. That running Backend predates the latest source/schema changes and was not restarted for this fix pass.
- No migration/demo seed was executed against Azure. Isolated PostGIS demo readiness, real review submission, native two-account isolation and database concurrency/rollback acceptance remain unverified. Existing paid records remain outside demo scope.

The following records the initial 18 November verification and must not be read as the latest runtime status.

## Approved contract

1. Passenger invitation follows authoritative BOARD/ALIGHT and Booking COMPLETED; it does not wait for Trip COMPLETED.
2. Passenger completion belongs to Booking, not a separate passenger Trip. Flow 6 never fabricates operation events.
3. Review is optional: explicit 1–5 stars, trimmed reason required at 1–2, optional comment at 3–5. "Để sau" retains manual booking entry. Payment is not a prerequisite.
4. Remaining passengers, further dropoffs and destination completion remain Flow 5 operations.
5. Driver reviews individual eligible booking holders only after Trip COMPLETED. Unrated rows are skipped; seats do not multiply reviews.
6. Persist separate role ratings/counts. No composite Trust Score calculation or rating-to-booking restriction. Conduct adjudication is separate.
7. JWT-derived ownership, authoritative state, validation, transactional batch submission, identical replay and conflicting-replay rejection protect review writes. Sent-review history is owner-only.

## Changes

- Backend submission, opportunity and invitation queries now require COMPLETED booking state, rather than merely excluding CANCELLED. BOARD/ALIGHT and driver Trip completion checks remain mandatory.
- Mobile validation now rejects fractional/out-of-range/nonfinite stars and comments above 500 trimmed characters. Removed unsupported review-expiry wording.
- Passenger modal uses shared accessible action/loading buttons. No mandatory review, default stars or shared driver rating was introduced.
- Persisted the approved clarification in both repository master contexts and concise agent instructions.

## Executed checks

- Backend build: passed.
- Backend unit run: 93 suites passed, 530 tests passed; 2 suites / 17 tests skipped. The initial plural `--testPathPatterns` flag was not recognized by the installed Jest version and the run covered the entire default unit set, not just reviews.
- Explicit focused backend rerun (`--runTestsByPath`): reviews/security/history/counts, 4 suites / 22 tests passed.
- Mobile reviews/invitations/history/booking tests: 4 suites / 17 tests passed after changes.
- Mobile TypeScript and ESLint for changed implementation/test files: passed.
- Security regressions cover cross-account write denial, premature driver review, missing BOARD/ALIGHT, cross-trip booking, all non-COMPLETED booking statuses despite stale events, identical/conflicting replay, validating the whole batch before inserts and recipient-bound invitation acknowledgment.

These are unit/security regression checks, not a live API penetration test or native acceptance.

## Runtime/demo blocker

- Existing Backend `.env` targets Azure, not the local PostgreSQL instance. Backend intentionally not started against that database.
- Local PostgreSQL 17 is running on 5432, but configured application credentials fail authentication. Its installed extension directory has no PostGIS control file. Docker CLI was not found at the standard path.
- ADB reports no connected device; an AVD named Pixel_10_Pro exists but was not opened.
- Metro launch failed before listening: installed node_modules is missing `expo-splash-screen`, despite package.json/lockfile declaring version 57.0.11. No dependency versions were changed. Restore locked dependencies before retrying; do not remove the splash plugin to bypass this failure.
- No SQL seed was executed, no remote migration was run and no real journey/payment record was modified. Paid order 1000000000 is outside the demo scope.

Next: provide a usable local/test PostGIS connection (and compatible Redis) or explicitly approve a separate environment setup. Migrate only that isolated database, create marked demo accounts/trips/bookings/events without pre-submitting reviews, start Backend, then verify unauthenticated/IDOR/replay/batch/history scenarios over GraphQL and open the review UI. Do not treat unit results as completion of those steps.
