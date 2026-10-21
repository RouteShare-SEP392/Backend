# Booking API Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make booking commands, preview, driver review, and notifications ready for the approved mobile booking flow.

**Architecture:** Keep the NestJS/GraphQL modular monolith. BookingCommandService owns locked state changes; a small capacity helper evaluates pending requests after confirmation. A read-only preview reuses route and fare engines; booking creation revalidates under the trip lock. BullMQ sends stakeholder notifications after commits.

**Tech Stack:** NestJS, GraphQL code-first, TypeORM/PostgreSQL/PostGIS, Redis/BullMQ, Jest.

**Spec:** ../../../../Frontend-mobile/docs/superpowers/specs/2026-10-21-booking-mobile-flow-design.md

## Global Constraints

- Only CONFIRMED bookings reserve seats; PENDING requests expire at the planned pickup time.
- CONFIRMED transitions atomically reject only pending requests that do not fit across their whole partial route interval.
- Reason codes: DRIVER_DECLINED and SEATS_UNAVAILABLE. Driver explanation is optional and at most 200 trimmed characters. EXPIRED derives from the pickup deadline.
- Booking/approval remains limited to PUBLISHED trips. No live GPS, IN_PROGRESS booking, RabbitMQ, new worker, or subscription.
- Estimates are never final payable fares; keep both stakeholder notifications after commit through existing BullMQ best-effort delivery.
- Use authenticated ownership, Vietnamese product copy, migrations, and focused tests. Do not run small-change suites against remote Azure PostgreSQL.
- Do not commit, push, merge, amend, or squash without explicit user authorization for this work, even where this skill normally includes commit steps.

## Review Focus

- Two approvals competing for the last seat: one confirms, the other fails or is already REJECTED; never oversell. Covered in Task 2 tests.
- Requests on disjoint partial intervals: only truly unfillable requests are rejected. Covered in Task 2 tests.
- Confirmation exactly at pickup deadline: booking expires, never confirms; retry is idempotent. Covered in Task 2 tests.
- Preview from a looping/ambiguous route or stale position: ordered valid pair or clear error, and create still rechecks. Covered in Task 3 tests.
- Unowned trip/booking or malformed cursor: no passenger/private route data leaks. Covered in Task 4 tests.

---

## File map

- `src/core/database/migrations/1792886400000-AddBookingRejectionDetails.ts`: nullable rejection code and explanation, safe upgrade of existing rows.
- `src/modules/bookings/entities/booking.entity.ts`, `enums/booking-rejection-reason.enum.ts`: persistent reason contract.
- `src/modules/bookings/services/booking-command.service.ts` and `pending-capacity.service.ts`: locked transitions and post-confirmation pending scan.
- `src/modules/bookings/dto/booking-preview.input.ts`, `booking-preview.dto.ts`, `services/booking-preview.service.ts`: server-authoritative read-only preview.
- `src/modules/trips/services/trip-route-candidates.service.ts`: trip-scoped ordered route-pair lookup shared with preview.
- `src/modules/bookings/services/booking-query.service.ts`, `dto/booking.dto.ts`, `bookings.resolver.ts`: actor-safe driver and passenger queries.
- `src/modules/notifications/services/booking-notification.service.ts` and `notification-delivery.service.ts`: reason-specific copy and subject-aware push payload.
- `src/modules/bookings/bookings.module.ts` and `src/schema.gql`: register providers and publish the code-first contract.

### Task 1: Rejection reason and editable driver explanation

**Files:** Create migration and `booking-rejection-reason.enum.ts`; modify booking entity, DTO, resolver, command service, notification service; test `booking-command.service.spec.ts` and `booking-notification-dual.spec.ts`.

**Interfaces:** `rejectBooking(id: ID!, explanation: String): BookingDto!`. `BookingDto.rejectionReasonCode: BookingRejectionReason` and `driverRejectionExplanation: String` are nullable. Service signature: `reject(driverId: string, bookingId: string, explanation?: string): Promise<Booking>`.

- [ ] Write failing tests: driver reject stores DRIVER_DECLINED and the selected/edited explanation; omitted explanation stores "Không thể nhận yêu cầu này"; blank or over-200-character input is rejected; non-driver cannot reject; notification to both actors contains the final explanation.
- [ ] Run `npx jest src/modules/bookings/services/booking-command.service.spec.ts src/modules/notifications/services/booking-notification-dual.spec.ts --runInBand --cacheDirectory .jest-review-cache` and confirm new assertions fail for the missing contract.
- [ ] Add the enum, nullable DB columns and migration, DTO/resolver fields, validation, and notification payload/copy. Never put DRIVER_DECLINED on automatic rejection. Preserve legacy rows with null reason.
- [ ] Rerun the focused command; expect all assertions to pass, then run `npm run build` and expect exit 0.
- [ ] Review only these files and prepare a Conventional Commit when the user authorizes commits.

### Task 2: Reject pending requests that no longer fit

**Files:** Create `src/modules/bookings/services/pending-capacity.service.ts` and its spec; modify command service/module and command spec.

**Interfaces:** `PendingCapacityService.rejectUnfillable(manager: EntityManager, trip: Trip): Promise<Booking[]>` returns bookings changed to REJECTED with SEATS_UNAVAILABLE. BookingCommandService turns each returned booking into one BookingNotificationWork; post-commit enqueue iterates all work items.

- [ ] Write failing tests: three same-interval PENDING requests for one seat cause one CONFIRMED and two SEATS_UNAVAILABLE rejections; a disjoint pending interval stays PENDING; automatic confirmation performs the same scan; a new manual request with no current capacity fails at creation; competing confirmations cannot oversell; confirmation exactly at deadline expires and no scan confirms it.
- [ ] Run `npx jest src/modules/bookings/services/pending-capacity.service.spec.ts src/modules/bookings/services/booking-command.service.spec.ts --runInBand --cacheDirectory .jest-review-cache`; expect new tests to fail.
- [ ] Under the existing pessimistic trip lock, save the newly confirmed booking, batch-load remaining PENDING segments and CONFIRMED occupancy, evaluate each with the existing minimumAvailableSeats interval engine, and save only unfillable requests with incremented transitionVersion and SEATS_UNAVAILABLE. Return all notification work after the transaction; enqueue once per changed booking. Keep expiry/retry behavior intact.
- [ ] Rerun focused tests and build; expect pass and exit 0. Check transaction rollback when a rejection write fails and no work is enqueued.
- [ ] Review as one independently testable change; commit only on explicit authorization.

### Task 3: Read-only booking preview

**Files:** Create preview input/DTO/service and service spec; modify TripRouteCandidatesService and spec, BookingsResolver, BookingsModule, schema.

**Interfaces:** `bookingPreview(input: BookingPreviewInput!): BookingPreviewDto!` is authenticated. Input has tripId, pickup/dropoff LatLng and labels, seatsBooked (1..4). Output has snapped coordinates, labels, pickup/dropoff trip-leg IDs and nine-decimal fractions, planned times, availableSeatsOnSegment, estimatedTotalAmount. `TripRouteCandidatesService.findForTrip(tripId: string, pickup: LatLngInput, dropoff: LatLngInput, radiusMeters: number): Promise<RouteCandidatePair | null>`.

- [ ] Write failing tests: a valid route yields ordered snapped positions and the same estimate engine as create; an ambiguous/looping route never reverses pickup and dropoff; >5 km or expired/IN_PROGRESS trip fails; unavailable seats fail; preview has no booking/seat write; create rejects a position that became stale after preview.
- [ ] Run `npx jest src/modules/bookings/services/booking-preview.service.spec.ts src/modules/trips/services/trip-route-candidates.service.spec.ts src/modules/bookings/services/booking-route.service.spec.ts --runInBand --cacheDirectory .jest-review-cache`; expect the new tests to fail.
- [ ] Implement trip-scoped PostGIS projection and ordered candidate selection. Reuse buildLegSpans, minimumAvailableSeats, estimated-fare engine and configured search radius capped at 5 km. Do not reserve seats or promise the preview price at create time.
- [ ] Rerun focused tests and build; expect pass. Review SQL order, indexes and query bounds.
- [ ] Prepare a separate commit only when authorized.

### Task 4: Actor-safe driver trip requests and passenger list

**Files:** Modify BookingQueryService/spec, BookingDto, BookingsResolver, schema; create booking-list-scope enum if using a scope argument.

**Interfaces:** `driverTripBookings(tripId: ID!, status: BookingStatus, first: Int = 20, after: String): BookingPage!` permits only the trip owner. `myTripPendingBookingCounts: [TripPendingBookingCount!]!` returns tripId/count pairs for the authenticated driver's PUBLISHED trips in one grouped query. `myBookings(scope: BookingListScope = ALL, first: Int = 20, after: String): BookingPage!` retains existing ALL default; PASSENGER excludes driver-side bookings. BookingDto adds passengerDisplayName and pickup/dropoff lat/lng for authorized actors.

- [ ] Write failing tests: owner sees only requests for their trip, ordered by planned pickup then ID for stable pagination; grouped pending counts cover only the driver's PUBLISHED trips; unrelated user gets an indistinguishable not-found response; PASSENGER scope excludes driver-side items; malformed cursor fails; a pending request exposes no unrelated private phone/document data.
- [ ] Run `npx jest src/modules/bookings/services/booking-query.service.spec.ts --runInBand --cacheDirectory .jest-review-cache`; expect new tests to fail.
- [ ] Implement SQL-filtered paginated queries and DTO mapping with owner checks in the backend. Avoid loading all bookings into Node.js or using N+1 passenger lookups.
- [ ] Rerun focused tests and build; expect pass.
- [ ] Review query plans and pagination ordering; commit only when authorized.

### Task 5: Inbox/push routing and backend handoff

**Files:** Modify NotificationDeliveryService/spec, BookingNotificationService/spec, notification DTO/resolver if needed, schema and `docs/booking-notifications-runbook.md`.

**Interfaces:** Created-notification metadata carries `notificationId` plus exactly one of `bookingId`/`tripId` to Firebase push. Existing `myNotifications` and `markNotificationRead` remain authenticated and owner-scoped.

- [ ] Write failing tests: booking push carries bookingId and notificationId; trip push carries tripId and notificationId; a duplicate inbox insert emits no second push; driver-declined and capacity-rejected copy differs; unauthorized inbox read remains inaccessible.
- [ ] Run `npx jest src/modules/notifications/services/notification-delivery.service.spec.ts src/modules/notifications/services/booking-notification-dual.spec.ts src/modules/notifications/services/notification-inbox.service.spec.ts --runInBand --cacheDirectory .jest-review-cache`; expect new tests to fail.
- [ ] Extend created-row metadata and push payload without inserting a second queue or exposing personal data. Update runbook with migrated schema, accepted commit-to-enqueue gap, and failure inspection steps.
- [ ] Rerun focused tests, `npm test -- --runInBand --cacheDirectory .jest-review-cache`, `npm run build` and `git diff --check`; expect zero failures. Remove only the verified local Jest cache path.
- [ ] Have the user run/verify pending migrations on their intended database, then perform two-account API checks before claiming runtime readiness. Do not bypass migration guards or connect automated small-change suites to remote Azure.
- [ ] Summarize remaining risks and commit only if the user explicitly authorizes this work.

## Handoff to FE plan

After Tasks 1-5, provide the generated GraphQL schema and verified two-account API behavior to `../../../../Frontend-mobile/docs/superpowers/plans/2026-10-21-booking-mobile-flow.md`. FE implementation may use mocked GraphQL contracts for its own tests before backend runtime verification, but must not claim end-to-end completion until this handoff passes.
