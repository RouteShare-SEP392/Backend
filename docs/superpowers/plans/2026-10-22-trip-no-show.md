# Trip no-show recovery implementation plan

> Execute inline with superpowers:executing-plans. No commits or server restarts are authorized.

**Goal:** Resolve overdue PUBLISHED trips safely, including bookings, violations and inbox notifications.
**Architecture:** A trips module service owns the locked transaction. The existing BullMQ processor delegates to it. A persistent one-minute BullMQ scheduler reconciles up to 100 overdue trips per batch using the same service.
**Tech stack:** NestJS, TypeORM/PostgreSQL, BullMQ, existing notification delivery.
**Spec:** User-approved design in chat and ROUTESHARE_MASTER_CONTEXT.md, lifecycle section.

## Constraints and review focus
- Recheck database time and trip state under its write lock at departure + 15 minutes.
- Only CONFIRMED bookings trigger no-show penalties; pending-only trips expire without penalties.
- Lock bookings after trip, in stable ID order. Save booking states, violation and inbox rows atomically; push after commit only.
- Use stable notification IDs and terminal-state no-ops for repeated/concurrent jobs. Do not alter payments or claim refunds.
- Recovery must tolerate one bad trip without skipping all remaining rows and expose failures. Never send late departure reminders.

## Tasks
- [x] Add failing service regressions: deadline, no confirmed passengers, confirmed + pending, terminal states, rollback and notification commit ordering.
- [x] Implement service and processor delegation; preserve reminder delivery.
- [x] Add failing scheduler/recovery tests, then implement startup scheduler registration and bounded reconciliation.
- [x] Run focused lifecycle, driver penalty and booking regressions plus production TypeScript; review concurrency and notification idempotency.
- [ ] Validate running backend code before retrying the diagnosed failed job; inspect resulting trip, booking, violation and inbox rows without displaying PII.

## Execution ledger
- User approved implementation and reprocessing existing failed lifecycle work. Preserve unrelated workspace edits; work inline on existing feat branch.

- Verification: 56 focused tests across trip scheduling/search, lifecycle, driver penalties, booking commands, interval capacity, fares and notification delivery passed. Production TypeScript passed; scoped diff whitespace check passed.
- Operational replay: the diagnosed trip is CANCELLED/DRIVER_NO_SHOW; its confirmed booking is CANCELLED; one SUSPENDED_24H violation exists; two booking cancellation inbox rows and one driver trip notice exist. FCM accepted the two driver sends; passenger had no registered token. No overdue PUBLISHED trips remain in the inspected database.
- Runtime dependency: the existing failed job was requeued after committing the new transaction. Final Redis inspection reports waiting, zero workers, not paused, and no recovery scheduler yet. The user must run/restart their backend to load the updated processor and register recovery; no user-owned process was started or stopped by the agent.
- Review: terminal states skip before writes; trip-first locks serialize approval/cancellation; driver penalty deduplication stays under the driver-profile lock; inbox and business writes share one transaction. Push remains best effort. Payment/refund records are untouched. The recovery batch is bounded to 100; full Redis deletion requires backend startup to re-register its scheduler.
