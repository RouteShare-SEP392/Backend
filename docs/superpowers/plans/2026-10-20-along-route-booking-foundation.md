# Along-route Booking Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. RouteShare's working agreement selects inline work unless the user explicitly requests delegation.

**Goal:** Persist stable trip and booking intervals, find passenger pickup/dropoff positions along a saved route, and report exact interval seat availability.

**Architecture:** Published `trip_route_legs` keep geometry and timing; one immutable `trip_leg` per route leg snapshots pricing. `bookings` stores two projected route positions and `booking_segments` stores partial leg intervals. PostGIS finds bounded spatial candidates, while a pure interval engine computes capacity from CONFIRMED segments; search is advisory and the later booking-confirm command rechecks under a trip lock.

**Tech Stack:** NestJS, GraphQL code-first, TypeORM, PostgreSQL/PostGIS, Jest.

**Spec:** `docs/superpowers/specs/2026-10-20-along-route-booking-foundation-design.md`

## Global Constraints

- Driver rests remain optional published itinerary milestones; passenger endpoints do not modify `trip_stops`.
- Search radius uses the configured default and never exceeds 5 km. Search respects the existing Vietnam calendar horizon and pickup time window.
- Only `CONFIRMED` bookings reserve seats. `PENDING` requests do not reserve; later confirmation locks the trip and recalculates capacity.
- Each passenger booking has a fixed seat count. Use `[start,end)` intervals and process alighting before boarding at equal boundaries.
- The driver-entered rate is the total passenger share per km, excluding the driver's own cost. Final amounts and discounts are outside this slice.
- Backend user-facing labels and errors are Vietnamese. No new broker or test Compose project. Run no tests or migrations against Azure PostgreSQL.
- Implementation work stays inline. Commit, push, or merge only when expressly authorized for that work.

## Review Focus

- A passenger selects the same crossing coordinate on different passes: route candidates retain distinct edge/path positions and pickup times (Task 4 test).
- Pickup/dropoff quantize to the same nine-decimal position: reject the empty traveled interval (Task 3 test).
- One booking alights where another boards: they do not consume seats at the same time (Task 3 test).
- Search sees a `PENDING` request and a `CONFIRMED` booking together: only the latter reduces available seats (Task 5 test).
- A legacy trip lacks complete saved route legs: it is excluded with a clear diagnostic rather than silently showing free seats (Task 1/4 tests).

---

## File map

- `src/core/database/migrations/1792454400000-CreateBookingFoundation.ts`: tables, constraints, indexes, eligible legacy backfill.
- `src/modules/trips/entities/trip-leg.entity.ts`: immutable booking/pricing leg; `trip-route-leg.entity.ts` remains travel metadata.
- `src/modules/bookings/entities/{booking,booking-segment}.entity.ts`: future booking state and partial occupancy records, without a new GraphQL booking command.
- `src/modules/bookings/engines/seat-capacity.engine.ts`: pure position ordering, span construction, and occupancy sweep.
- `src/modules/trips/services/trip-route-candidates.service.ts`: indexed PostGIS search and distinct route-pass projection.
- `src/modules/trips/services/trip-search.service.ts`: candidate, settings, and batched capacity orchestration.
- Existing trip creation, search DTO/resolver/module, and focused tests change only where these contracts require it.

### Task 1: Persist the fixed-leg and partial-booking schema

**Files:**
- Create: `src/core/database/migrations/1792454400000-CreateBookingFoundation.ts`
- Create: `src/modules/trips/entities/trip-leg.entity.ts`
- Create: `src/modules/bookings/entities/booking.entity.ts`
- Create: `src/modules/bookings/entities/booking-segment.entity.ts`
- Test: `test/booking-foundation/schema.integration-spec.ts` (opt-in disposable local PostGIS)

**Interfaces:**
- Produce `TripLeg { id, tripId, routeLegId, fromStopId, toStopId, sequenceOrder, distanceMeters, costPerKm, segmentCost }`.
- Produce `Booking { id, bookingCode, tripId, passengerId, pickupTripLegId, pickupFraction, pickupLocation, pickupLabel, plannedPickupTime, dropoffTripLegId, dropoffFraction, dropoffLocation, dropoffLabel, plannedDropoffTime, seatsBooked, status, expiresAt, fare fields }` using existing `BookingStatus`.
- Produce `BookingSegment { id, bookingId, tripLegId, startFraction, endFraction, seatsBooked, segmentAmount, finalizedAt }`.

- [ ] Write an integration test that migrates an empty disposable DB and checks `trip_legs.route_leg_id` uniqueness, `[0,1]` fraction checks, positive segment span, same-trip endpoint/segment foreign keys, and `booking_segments(booking_id,trip_leg_id)` uniqueness. Check that a complete legacy route is backfilled and an incomplete one is reported/excluded.
- [ ] Run only that local test with explicit guarded DB URL; expect it to fail before the migration exists. If no disposable local DB is available, record the test as pending and do not substitute Azure.
- [ ] Implement the migration and entity mappings. Backfill only trips with complete ordered route legs, stops, and pricing; create a GiST index on `trip_route_legs.geometry::geography`. Keep the existing `trips.available_seats` column for the old lifecycle code.
- [ ] Run the schema test where a disposable local DB exists; run `npx tsc --noEmit --incremental false --pretty false` in all cases. Expect migration constraints and types to pass.

### Task 2: Write trip legs atomically when publishing

**Files:**
- Modify: `src/modules/trips/services/trips.service.ts`
- Modify: `src/modules/trips/trips.module.ts`
- Test: `src/modules/trips/services/trips.service.spec.ts`

**Interfaces:**
- Consume the saved `TripRouteLeg`, ordered `TripStop`, and `TripPricing` from the trip-creation transaction.
- Produce one `TripLeg` per route leg with `sequenceOrder` matching the route leg, adjacent driver stop IDs, `distanceMeters`, `costPerKm = TripPricing.baseCostPerKm`, and `segmentCost = round(distanceMeters × costPerKm / 1000, 2)`.

- [ ] Add a focused test that creating a trip with two route legs writes exactly two matching trip legs in the same transaction, and a leg-write failure rolls back the trip.
- [ ] Run that test; expect it to fail because trip creation currently saves only `TripRouteLeg`.
- [ ] Save the `TripLeg` rows after route legs and pricing in the existing transaction; reject mismatched stop/route-leg counts instead of inventing a segment.
- [ ] Run the focused test and trip-creation checks; expect no partial trip on failure.

### Task 3: Calculate route intervals and peak occupancy

**Files:**
- Create: `src/modules/bookings/engines/seat-capacity.engine.ts`
- Test: `src/modules/bookings/engines/seat-capacity.engine.spec.ts`

**Interfaces:**
- Produce `RoutePosition { tripLegId: string; sequenceOrder: number; fraction: string }` and `LegSpan { tripLegId: string; startFraction: string; endFraction: string }`.
- Produce `buildLegSpans(pickup: RoutePosition, dropoff: RoutePosition, orderedLegs: readonly {id:string;sequenceOrder:number}[]): LegSpan[]` and `minimumAvailableSeats(totalSeats: number, candidate: readonly LegSpan[], confirmed: readonly (LegSpan & {seatsBooked:number})[]): number`.
- Convert PostgreSQL `numeric(12,9)` strings to integer billionths before comparing positions; do not compare JavaScript floating-point fractions directly.

- [ ] Add tests for A→C and B→D overlap with pickup/dropoff in the middle of one leg, an alight/board at the same fraction, intervals spanning multiple legs, a loop represented by distinct sequence/fraction pairs, and a positive distance that quantizes to zero. Assert the minimum seats across the entire candidate, not just the pickup leg.
- [ ] Run this single spec; expect missing exports.
- [ ] Implement boundary normalization, span construction, and a per-leg sweep that processes end events before start events. Reject invalid order, missing legs, out-of-range fractions, and empty spans.
- [ ] Run the spec; expect all capacity cases to pass.

### Task 4: Find route passages and planned pickup/dropoff times

**Files:**
- Create: `src/modules/trips/services/trip-route-candidates.service.ts`
- Test: `test/booking-foundation/route-candidates.integration-spec.ts` (same opt-in disposable local PostGIS)

**Interfaces:**
- Consume `SearchTripsInput`, settings-derived pickup/dropoff radius meters, and time-window bounds.
- Produce `RouteCandidatePair { tripId:string; pickup: RoutePosition & {longitude:number;latitude:number;distanceMeters:number;plannedAt:Date}; dropoff: same }[]`.
- Provide `findCandidates(input: SearchTripsInput, pickupRadiusMeters: number, dropoffRadiusMeters: number, windowStart: Date, windowEnd: Date): Promise<RouteCandidatePair[]>`.

- [ ] Add local PostGIS fixtures for a simple A→D route, a driver rest, two crossings of the same coordinate within one route leg, reversed pickup/dropoff, and a legacy trip without route legs. Assert distinct passage times, saved rest wait counted once, time/radius bounds, and legacy exclusion.
- [ ] Run the focused integration spec against the guarded local DB; expect failure before the query exists. Never run it against the application DB.
- [ ] Implement indexed `ST_DWithin` candidate-leg filtering, then edge-local projection with path index and prefix length; choose distinct local distance minima rather than one whole-line `ST_LineLocatePoint`. Order by route sequence/fraction, interpolate travel time from the preceding stop's planned departure, and bound returned pairs in SQL. Add a clear skipped-legacy diagnostic.
- [ ] Run the same integration spec and inspect its `EXPLAIN` on the disposable DB for use of the geography GiST filter; expect every fixture to match the documented route passage.

### Task 5: Expose search with exact seat availability

**Files:**
- Create: `src/modules/trips/services/trip-search.service.ts`
- Modify: `src/modules/trips/dto/trip-search-match.dto.ts`
- Modify: `src/modules/trips/dto/search-trips.input.ts`
- Modify: `src/modules/trips/trips.resolver.ts`
- Modify: `src/modules/trips/trips.module.ts`
- Modify: `src/modules/trips/services/trips.service.ts` (remove old stop-pair search after resolver handoff)
- Test: `src/modules/trips/services/trip-search.service.spec.ts`

**Interfaces:**
- Produce `TripSearchService.search(input: SearchTripsInput): Promise<TripSearchMatch[]>`.
- Extend `TripSearchMatch` with snapped pickup/dropoff coordinates, route leg IDs/fractions, planned pickup/dropoff times, and `availableSeatsOnSegment`; preserve the trip and requested-point distance fields used by current clients.
- Resolver delegates `searchTrips` to `TripSearchService`; no booking mutation is introduced.

- [ ] Add tests that the service asks PostGIS for bounded candidates, batch-loads CONFIRMED segments for candidate trip IDs, ignores PENDING/REJECTED/CANCELLED rows, uses `minimumAvailableSeats` over every crossed leg, hides passenger data, and preserves the configured radius/time/horizon rules. Include an empty and full-capacity case.
- [ ] Run the focused spec; expect failure before the service/DTO change.
- [ ] Implement the service and GraphQL DTO wiring. Remove the whole-trip `availableSeats` search predicate and old stop-pair matching. Keep search read-only and candidate results ordered by proximity, pickup time, and stable IDs.
- [ ] Run focused search, authorization, trip creation, and seat-engine tests; regenerate the code-first schema with the normal build. Expect search to show distinct passages and no reservation side effect.

### Task 6: Verify the slice and hand off to booking commands

**Files:**
- Update: `ROUTESHARE_MASTER_CONTEXT.md` and root `../ROUTESHARE_MASTER_CONTEXT.md` only if the implemented contract differs from the approved spec.
- Update: `docs/superpowers/specs/2026-10-20-along-route-booking-foundation-design.md` only for confirmed corrections, not an implementation diary.

- [ ] Run `npm run build`, `npx tsc --noEmit --incremental false --pretty false`, and the focused route/capacity/search tests. Run the opt-in PostGIS tests only with explicit disposable local DB configuration; report them as unrun if unavailable.
- [ ] Review state/concurrency boundaries: search is advisory, only CONFIRMED consumes seats, partial intervals survive back-to-back pickups, no client fraction is trusted, and later confirmation still requires the trip lock.
- [ ] Verify `git diff --check` and review the changed files for unrelated work. Present the result for user review; commit only after the user explicitly authorizes implementation commits.

## Execution handoff

Use inline execution: the schema, route projection, capacity engine, and search API depend on one another, and RouteShare's workspace rules request inline work. The next implementation plan should cover booking creation/approval/expiry plus outbox integration after this foundation is validated.
