# Trip lifecycle scheduler extraction

> Execute inline using superpowers:executing-plans. Backend only, on feat/trips-structure-cleanup. No commits or pushes without authorization.

## Design

TripLifecycleSchedulerService owns the existing BullMQ scheduling and bounded recovery cursor. TripsService keeps publication/query responsibilities and calls the injected scheduler after publication commits. RecurringTripsService, TripChangeService and TripLifecycleProcessor inject the scheduler directly. Preserve method behavior, queue/job IDs, revision handling, delays, retries, retention, best-effort errors and recovery ordering. Do not add compatibility methods, new queues, migrations or policy changes. Adapt existing tests and local fixture constructors; do not run against application/cloud databases.

## Tasks

- [x] Extract scheduler methods and move the existing installed-BullMQ validation regression to the scheduler test.
- [x] Update provider wiring, callers and local fixtures; retain post-commit dispatch ordering.
- [x] Verify TypeScript, focused publication/recurring/change/lifecycle tests, method equivalence and durable docs.
