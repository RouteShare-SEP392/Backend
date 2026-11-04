# Trips structure cleanup: stage one

> Execute inline using superpowers:executing-plans. Scope approved: ownership, providers, pure engines and shared helpers; preserve all business behavior. No commits or pushes without explicit authorization.

## Design

Keep a single TripsModule. TripsModule owns and exports TripRouteCandidatesService; BookingsModule consumes that instance. Journey completion/breakdown orchestration remains owned by BookingsModule and lives with its services under services/journey/. Pure GPS/progress/ETA/action engines and their tests live in trips/engines/. Deterministic lifecycle notification IDs belong to notifications/utils/; the active vehicle Redis key belongs to trips/utils/. Keep serialized IDs, Redis keys, public GraphQL contracts, transaction bodies and lock ordering unchanged. No schema or runtime dependency changes. TripChangeService decomposition and broad service regrouping are deferred.

## Tasks

- [x] Capture a baseline and preserve unrelated CI/mail changes plus uncommitted cutoff behavior; correct the stray `ok` token in the provider list.
- [x] Move three pure engines with their tests, and two journey orchestration services with their existing tests; rewrite inbound and local relative imports.
- [x] Extract shared notification ID / position-key helpers without compatibility re-exports; fix route-candidate provider ownership.
- [x] Update durable ownership/layout rules. Verify TypeScript and focused GPS, itinerary, capacity, fare, authorization, lifecycle and change regression tests. Review the diff for business-body equivalence.
