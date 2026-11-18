# Flow 6 runtime smoke — 19 November 2026

## Environment and scope

Restarted only the agent-owned Backend process with the latest built source. Existing approved Azure configuration and Redis 6380 were retained; Metro 8081 and Android emulator-5554 were already running. No migration, seed, fare/payment/lifecycle write or review submission was performed. Displaying the invitation through the real app did acknowledge that invitation using normal app behavior; this is a persisted write, not a read-only check.

## Observed passes

- GraphQL HTTP 200, readiness HTTP 200, Metro reports running.
- Running GraphQL schema exposes optional `bookingId` on `myReviewInvitations`.
- Unauthenticated invitation query is rejected.
- Existing driver/passenger demo sign-ins succeeded without displaying tokens.
- Both demo accounts read invitations and sent history from actual PostgreSQL: driver history 2, passenger history 1. Passenger initially had 1 eligible invitation.
- Optional booking scope executes in real PostgreSQL and returns an empty list for a valid nonexistent booking. Malformed scope returns the expected Vietnamese validation error.
- Android development client loaded the current Metro bundle via ADB reverse. After waking/dismissing the emulator keyguard, the passenger review popup was visible with no preselected stars, actual route labels, quick tags and optional comment.
- Selecting 1 star hid praise tags, displayed the required reason field and explanatory copy, and left the submit control disabled without a reason. Verified from the Android accessibility hierarchy, not a mocked component.
- Selected "Để sau", force-stopped and reopened the app without clearing storage. Home appeared without a repeat popup. A second API smoke showed passenger invitations 0 and sent history still 1, consistent with acknowledgment and no submitted review.
- Opened `routeshare://my-reviews`: the native screen displayed its existing 5-star review, route, date and feedback tag.

## Evidence and repeatability

- `scripts/verify-flow6-runtime.cjs` is a non-destructive API smoke using the repository's existing demo-account convention. It never prints tokens and contains no review/ack/lifecycle mutation or SQL.
- Android hierarchy captures on emulator: `/sdcard/flow6-window.xml`, `/sdcard/flow6-low-rating.xml`, `/sdcard/flow6-relaunch.xml`, `/sdcard/flow6-history.xml`.
- Current Backend is left running for user verification; no commit/push performed.

## Not established

No end-to-end review submission, new rating aggregation, duplicate submission replay, native two-account switching, forced acknowledgment/storage failure or actual DB concurrency/rollback acceptance. Existing demo credentials do not establish that every eligible booking is an expendable test fixture; do not submit an invented rating into retained Azure data. No comprehensive penetration test was run. The native dev overlay displayed a warning banner; this smoke does not establish a warning-free/release build.
