# Trip change responsibility extraction

> Execute inline using superpowers:executing-plans. Continue the approved backend cleanup on feat/trips-structure-cleanup only.

## Design

Keep TripChangeService as the transaction-owning orchestrator for cancellation, preview and committed changes. Extract TripChangeItineraryService under services/changes to hydrate saved itinerary data and validate frozen fields/route changes. Extract TripChangeEffectsService there to mutate trip/booking cancellation state, retime/expire bookings and persist related inbox/outbox using the caller EntityManager. Helpers never open transactions, enqueue delivery or schedule lifecycle jobs. Code cleanup remains a separate post-commit helper call. Preserve clock checks, lock order, idempotency, revision/fingerprint rules, saved geometry, original appointments and notification IDs/content. No migrations, API changes, mobile changes or extra Nest modules.

## Tasks

- [x] Extract the existing implementations without altering business decisions or statement order.
- [x] Register helpers and adapt existing unit/local integration fixture construction; retain behavioral regressions, avoid implementation-mirroring tests.
- [x] Verify focused cancellation/retime/replacement/cutoff regressions and TypeScript; compare relocated method bodies and inspect transaction/after-commit boundaries.
- [x] Update durable ownership guidance and prepare the result for review.
