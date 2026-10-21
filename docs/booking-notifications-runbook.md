# Booking notification operations

Run the backend API with Redis available. The API also hosts the BullMQ `booking-notifications` processor and the pending-booking expiry poller; there is no separate booking worker command.

After a booking transition commits, the API enqueues an immediate job. The processor inserts one in-app notification for each stakeholder in a PostgreSQL transaction, then sends best-effort Firebase push. Jobs retry transient processing errors up to five times with exponential backoff. Exhausted jobs remain in BullMQ for inspection. Job IDs use the booking ID and transition version; notification rows are deduplicated by `(event_id, recipient_id, notification_type)`.

The commit-to-enqueue gap is intentionally best effort. If Redis is unavailable or the API stops in that gap, the booking remains committed but its notification may be missing. Inspect backend logs and BullMQ failed jobs when a notification is absent. Retry a failed job only after fixing its cause; the inbox insert is idempotent.

Migration `1792713600000` removes the former PostgreSQL outbox only when all its rows are processed. If it fails, reconcile the pending old rows before retrying. Do not delete pending rows to bypass the guard.

Before using the booking review API, run `npm run migration:run` against the intended database. Migration `1792886400000` adds nullable `rejection_reason_code` and `driver_rejection_explanation` columns to `bookings`; existing rejected rows retain null reasons. No separate worker or RabbitMQ process is needed for these notifications.

Authenticated booking operations expose `bookingPreview(input)` for a read-only route, seat and fare estimate; `createBooking(input)` rechecks the same conditions under the trip lock. `driverTripBookings(tripId, status, first, after)` is owner-only, `myTripPendingBookingCounts` groups pending requests by owned published trip, and `myBookings(scope: PASSENGER, first, after)` serves the passenger list. `booking(id)` serves only its passenger or trip driver. The driver can use `rejectBooking(id, explanation)` with an optional explanation of at most 200 characters; automatic capacity rejections carry `SEATS_UNAVAILABLE` instead. Pending requests expire at planned pickup, including when confirmation is attempted at the deadline.

Use two accounts to verify a PENDING request, driver confirmation/rejection, passenger cancellation and expiry. Check both inboxes and push navigation after each transition. For one remaining seat, confirming one overlapping request should reject requests that no longer fit; a request on a disjoint interval should remain pending. The preview fare is an estimate and may change when booking is created. This device/database verification has to be performed after migration and is separate from unit checks.


## Trip no-show recovery
- The trip-lifecycle worker handles departure + 15 minutes using the database clock under the trip lock. Pending-only trips expire without a penalty; confirmed trips and active bookings are cancelled with DRIVER_NO_SHOW and the existing driver penalty.
- A persistent trip-lifecycle-recovery BullMQ scheduler runs every 60 seconds after API initialization. Each batch scans at most 100 overdue PUBLISHED trips. Failures remain visible; successful trips disappear from subsequent scans.
- State, violations and driver/passenger inbox rows commit together; push follows commit and remains best effort. Repeated jobs are terminal-state no-ops.
- Reload/restart the backend to load the updated worker and register the scheduler. Do not retry booked-trip jobs on the old worker.
- Inspect one trip without changing it: `node -r ts-node/register -r tsconfig-paths/register scripts/replay-trip-no-show.ts <trip-uuid>`.
- After review, the same command with `--apply` runs the current transaction service on that trip, attempts push, and retries its failed BullMQ job only after state has committed. This may apply the normal driver suspension; it does not issue refunds or rewrite payment data. No schema migration is required for this change.
