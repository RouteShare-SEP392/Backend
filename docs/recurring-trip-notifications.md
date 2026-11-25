# Recurring trip notifications

## Driver publication

Friday at 18:00 Vietnam time, send one generic reminder per driver with at least one non-archived reminder-mode template with a successful initial batch. The reminder does not query dated trips. Sunday at 18:00, check missing dates in the upcoming Monday-to-Sunday week in one database query. Notify affected drivers and approved enrollments whose selected dates are missing. Weekly run records prevent duplicate evaluation across restarts and replicas. Both checks can catch up within their respective weekly windows. Discard unfinished legacy per-template reminder work. Automatic publication retains its daily schedule.

## Passenger notifications

Requests start pending driver approval. Approval applies to subsequently published occurrences on the selected weekdays. The publication transaction creates dated priority records and work for matching enrollments. Reminder mode sends an invitation with its own priority deadline (default six hours, capped at departure and subject to trip lifecycle). Acceptance rechecks eligibility and capacity. Auto-book mode confirms a booking only if the approved scope, capacity and passenger schedule permit it. Confirmed bookings use the ordinary booking inbox notifications for passenger and driver. Some failures produce a skipped or blocked notice; not every skipped date produces a push. Stopping an enrollment prevents further work and preserves existing bookings.

## Storage and delivery

| PostgreSQL table | Role |
| --- | --- |
| recurring_work_outbox | Durable work to generate a batch, issue a driver reminder or process a dated enrollment. |
| notifications | Recipient-scoped inbox and persisted content shared with ordinary notifications. |
| recurring_publication_reminder_expiries | Optional one-to-one expiration timestamp for a driver publication reminder. |
| notification_push_outbox | Shared push delivery and retry queue. |

The inbox, expiry row and push intent are written together. BullMQ processes committed work. Push provider acceptance does not establish device delivery.

The driver reminder expiry is currently calculated from the Friday reminder slot plus the configured lifetime (default 48 hours) when the worker processes it. The worker suppresses expired work before creating inbox content. Once created, the inbox keeps its timestamp. The push deadline is the earlier of that timestamp and the ordinary 24-hour deadline. The app marks an expired reminder when it opens the detail and still offers a fresh schedule preview. Old notifications without an expiry remain readable.

## Independent states

- Template registration is ARCHIVED when archived, OPEN when a future PUBLISHED occurrence exists, and WAITING otherwise. This is derived from persisted trip data. It does not guarantee a seat on the passenger's segment.
- Enrollment is PENDING_APPROVAL, APPROVED, NEEDS_CONSENT, REJECTED or STOPPED. Approval grants eligibility for future matching occurrences.
- A dated outcome tracks the invitation or booking for one date, including skipped, blocked or obsolete work. Booking status remains authoritative for whether a seat was confirmed.
- Reminder expiry affects that message and its push. No delayed job changes template registration when a reminder expires.

## Review and rollout

Apply AddNotificationExpiry before running upgraded notification writers and readers. Deploy the updated backend before clients that request expiresAt. Review was based on source and migration definitions. PostgreSQL migration execution and real-device push delivery still need verification.

The UI evaluates expiry when opening the notification. There is no live countdown or refresh at the boundary while the detail remains open.

## Driver reminders for recurring publication

For active reminder-only templates, retain the driver reminder at 18:00 Friday Vietnam time. Add an independent driver reminder after a dated recurring trip reaches COMPLETED and the same template has no upcoming published trip. Evaluate after completion is persisted, deduplicate by completed trip, and link to recurring management. The Friday reminder does not suppress the completion reminder. The Sunday 18:00 Vietnam-time missing-date check remains in effect for affected drivers and approved passengers.
