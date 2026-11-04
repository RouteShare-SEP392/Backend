# Trip service folder grouping

> Execute inline using superpowers:executing-plans. Approved scope: finish the agreed Backend folder layout on feat/trips-structure-cleanup; do not commit/push automatically.

## Design

Keep TripsService and its tests at services/. Group service implementations with their tests under publication/, changes/, recurring/, active/, lifecycle/ and search/. Keep pure engines in engines/, workers in queues/, and resolvers/module definitions at the module root. Rebase every affected relative import and mock path across src/, test/ and scripts/, including imports between moved services and unchanged helpers. Do not create barrel files or extra Nest modules. Preserve current uncommitted refactors, business bodies, provider registrations, transaction boundaries and unrelated CI/mail changes.

## Tasks

- [x] Move every flat service/test except TripsService into the agreed responsibility group.
- [x] Update caller paths, type-only imports, fixture scripts and durable layout rules.
- [x] Verify TypeScript, trip/booking unit regressions, unchanged class/function bodies and final folder tree. Exclude database integration tests; do not connect to application/cloud DBs.
