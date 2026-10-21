# Booking notification operations

Run the backend API with Redis available. The API also hosts the BullMQ `booking-notifications` processor and the pending-booking expiry poller; there is no separate booking worker command.

After a booking transition commits, the API enqueues an immediate job. The processor inserts one in-app notification for each stakeholder in a PostgreSQL transaction, then sends best-effort Firebase push. Jobs retry transient processing errors up to five times with exponential backoff. Exhausted jobs remain in BullMQ for inspection. Job IDs use the booking ID and transition version; notification rows are deduplicated by `(event_id, recipient_id, notification_type)`.

The commit-to-enqueue gap is intentionally best effort. If Redis is unavailable or the API stops in that gap, the booking remains committed but its notification may be missing. Inspect backend logs and BullMQ failed jobs when a notification is absent. Retry a failed job only after fixing its cause; the inbox insert is idempotent.

Migration `1792713600000` removes the former PostgreSQL outbox only when all its rows are processed. If it fails, reconcile the pending old rows before retrying. Do not delete pending rows to bypass the guard.
