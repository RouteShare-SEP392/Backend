# Active trip operations and mobile tracking

Date: 2026-10-22
Status: Proposed design for review; no implementation or new thresholds approved yet.
Scope: Backend and native mobile. Supersedes conflicting earlier published-only approval, cancellation deadline and full-party attendance assumptions for this release.

## Intent and boundaries

Both roles must find an active trip from Home and understand the next action. Drivers follow their saved route with an ordered service itinerary; passengers distinguish their pickup appointment from the current estimated vehicle arrival. Booking state, physical boarding, fare finalization and payment remain separate.

Use foreground GPS, saved geometry and existing NestJS/GraphQL, PostgreSQL and BullMQ. No turn-by-turn navigation, automatic rerouting, background tracking, new in-progress bookings, mid-trip endpoint edits, early-dropoff repricing, payments or automatic passenger penalties. Location is evidence, not proof of misconduct.

## Confirmed journey

1. Owner starts PUBLISHED -> IN_PROGRESS within [departure - 15 minutes, departure + 15 minutes). Starting without passengers is allowed. Use database time and the same trip write lock as no-show; at the upper boundary starting is rejected even if the job is delayed. An already-started retry succeeds without duplicate effects.
2. Persist start notifications for the driver and every CONFIRMED passenger in the state transaction; push after commit. Push receipt is not a precondition. Offline clients synchronize on reconnect.
3. Home shows active trips before upcoming trips. Driver card summarizes next service point; passenger card distinguishes waiting for pickup from onboard. Opening resumes the server-backed operational view.
4. No new requests after start. Existing PENDING requests remain eligible until their original pickup deadline, subject to fresh unambiguous progress and capacity checks under the trip lock. Confirming late sends one confirmation explaining that the vehicle is already moving. Past-deadline requests expire; requests reliably passed earlier become REJECTED with a dedicated PICKUP_PASSED reason, preserving history and notifying both parties. Stale/off-route/ambiguous progress cannot reject them or permit approval.
5. Driver reports arrival near a pickup. Early arrival does not move the appointment or force early boarding. Passengers may voluntarily board early using their code.
6. Driver verifies each booking's passenger-held code online before recording BOARD. A booked party may board with fewer people; no headcount input is collected. Fixed booked seats determine reserved capacity and cost weight once boarded.
7. Before BOARD, passengers may cancel with an optional reason. Cancellation and BOARD serialize under trip then booking locks; the first committed transition wins. Retries are idempotent.
8. Without BOARD, the driver may report not meeting the passenger once verified arrival and the appointment have occurred, with no additional grace wait. Close as CANCELLED with a separate PASSENGER_ABSENCE_REPORTED reason, not a fault verdict. Record evidence, release capacity and notify both sides. No journey charge or automatic strike/fine; existing reporting/admin review handles disputes, including driver lateness.
9. Dropoff requires BOARD and verified proximity to the booked destination. Record ALIGHT once; do not silently change the booked interval. All co-located ALIGHT actions precede BOARD actions that depend on the released seats.
10. Complete only near the driver's destination with no onboard bookings and all confirmed bookings resolved. Atomically finalize interval costs and trip/eligible booking states; repeated completion cannot charge twice. Notify final amounts, without claiming paid status.

## State and cost contracts

Keep TripStatus and BookingStatus enums. BOARD/ALIGHT are unique operational events, not a second conflicting booking state machine. CONFIRMED plus BOARD without ALIGHT means onboard. After ALIGHT show "Đã trả khách" while finalization is pending; mark boarded/resolved bookings COMPLETED at trip finalization. Absence reports are CANCELLED plus an explicit reason, never a new passenger-fault status.

Reservations count CONFIRMED booked seats over fixed partial intervals. Financial occupancy counts booked seats only for bookings with valid BOARD/ALIGHT events on their booked interval. A 2-seat boarded booking contributes 2 units to both the denominator and its own share, even if only one person arrived. Exclude the driver and bookings never boarded. Sweep shared interval boundaries, conserve each non-empty interval's shared cost and apply the existing platform-fee/rounding rules; persist finalized segment amounts. Empty intervals create no passenger charge.

Fault-free cancellation is latched when a trustworthy ETA reaches appointment +15 minutes, or database time reaches appointment +15 minutes without BOARD regardless of GPS availability. Once granted it remains until BOARD. Other cancellations are logged without automatic penalties in this release. Preserve the original appointment and saved schedule.

## Map and ETA experience

Driver: map first, compact sheet with next stop/type/distance/ETA. Expand for ordered pickup/dropoff/rest milestones and request review. Group identical service coordinates at the same ordered route position; a repeated visit on a route loop remains a separate stop. Show alighting before boarding and individual booking actions. New requests use a red count badge and a brief notice, never automatically cover the map with a sheet. Show the code input only when relevant; the driver never receives the passenger code. Manual panning pauses following until "Theo xe" is selected. Review/input actions are intended while stopped.

Passenger before boarding: own optional GPS, authorized vehicle position, pickup, immutable appointment, live ETA and code. After boarding: follow position/progress on the passenger segment, remaining scheduled rests and dropoff. Distinguish the local user position from the driver's last reported position. Passenger GPS denial does not block vehicle viewing. Do not expose other passengers' identities, service points or codes. Existing planned-route context remains available, but live progress presentation prioritizes the passenger segment.

Initial ETA is an estimate based on fresh route progress and saved travel metadata, not a traffic-aware guarantee. Process downstream milestones in route order, including waits until earlier pickup appointments and remaining scheduled rests exactly once. Preserve planned rest durations and record actual rest arrival/departure so elapsed waits are not added again. Group coincident waiting points using the latest applicable appointment, not the sum of each passenger's wait. Display an update time. Stale GPS, ambiguous projection or off-route progress suspends current ETA and automatic passed-point decisions; retain appointment and show "Giờ xe tới đang cập nhật". No fallback to invented arrival times or automatic Directions requests.

## Technical defaults and confirmed code policy

The four-digit Redis boarding code and five-attempt limit are confirmed. Other thresholds below remain recommendations for review. Keep them server-owned and typed rather than FE constants.

| Setting | Proposed value / behavior |
|---|---|
| Foreground driver uploads | At most once per 5 seconds while moving; stationary heartbeat every 15 seconds |
| Viewer refresh | Every 5 seconds while focused/foreground; stop in background and refresh on resume |
| GPS usable age | At most 30 seconds; reject future timestamps over 5 seconds and out-of-order samples |
| GPS reported accuracy | At most 50 metres for progress and proximity actions |
| Arrival / BOARD / ALIGHT / finish | Fresh server-held driver sample within 150 metres of the saved target, with matching route occurrence |
| Off-route threshold | More than 100 metres from saved route, considering accuracy; uncertainty suspends conclusions |
| Pickup passed | Two consecutive valid samples beyond pickup by at least 100 route metres, with unique forward route matching; never nearest-coordinate-only on loops |
| Boarding code | Random 4 decimal digits including leading zeroes; booking-bound Redis namespace distinct from sign-in OTP; passenger-only retrieval; PostgreSQL BOARD determines consumption |
| Guess limit | Five failed attempts per booking/driver per 5 minutes; throttling never bypasses cancellation or absence rules |
| Location retention | Latest position only plus minimal evidence at operational actions, retained 30 days; disputed evidence held until case resolution |

A code is invalid after cancellation/absence, boarding or trip termination. Do not expire it at the original appointment: late pickup is allowed. Store the recoverable code and its generation identifier in Redis with bounded expiry, alongside atomic failed-attempt counters; do not store the code in PostgreSQL. Exclude it from logs, analytics, driver queries and push. Expiry must not simply follow the original appointment; a still-eligible passenger may obtain a replacement code. Offline display is limited to the signed-in passenger's cached booking and cleared on logout/termination; server validation remains authoritative.

Redis code handling does not create a distributed transaction. Acquire the trip then booking locks, verify driver ownership, current state/proximity and the current Redis code generation with atomic guess limiting, then persist BOARD in PostgreSQL. Do not delete the code before commit: a rollback must leave boarding retryable. After commit, conditionally delete only the verified generation. If cleanup fails, the committed BOARD still makes the code unusable. A repeated successful BOARD returns the persisted outcome without requiring the consumed code again, after authorization checks.

Issue/replace codes under the same booking lock so replacement cannot race successful verification. Redis loss, expiry or unavailability never establishes boarding or permits bypass. Once Redis recovers, the authenticated passenger can request a newly generated code for an eligible booking; previously cached codes may be invalid and the passenger must refresh. Do not reset the guess budget merely by replacing a code. Redis-wide data loss can reset transient counters; retain authenticated endpoint throttling and restrict recovery issuance rather than claiming those counters are durable. Cancellation/absence/termination invalidate code access by PostgreSQL state immediately; Redis cleanup is best effort after commit.

## Data and service responsibilities

Add transactional start/completion timestamps, latest route-progress/location data, minimal operation evidence, cancellation reason/explanation and latched late-cancellation eligibility through migrations. Reuse fixed route legs, reservation intervals and operational-event storage where present. Use unique event constraints and conditional writes for retries.

Thin authenticated resolvers delegate start, location updates, arrival, boarding, absence, dropoff and completion to owning services. Driver ownership is verified from JWT on every command; a caller cannot choose another user. Position update/approval serialize progress decisions with the trip lock. Existing booking services must explicitly support the approved IN_PROGRESS actions rather than bypassing state checks in UI. Keep the driver no-show job unchanged for unstarted PUBLISHED trips; skip started trips.

Latest location is Redis data with bounded expiry; operational evidence and state changes are PostgreSQL data. Never use a Redis-only flag to settle boarding, cancellation, fare or fault. On Redis loss show location unavailable; reload reliable fresh GPS before proximity/progress actions. No continuous GPS history is required. Stale network uploads must not move progress backwards or pass a pickup on a later loop occurrence.

New operational milestones persist inbox rows atomically with state changes and push after commit. Existing booking notification enqueue remains its documented best-effort boundary; do not claim durable delivery across that gap or add a new messaging subsystem.

## Authorization and failure handling

Owner driver may publish location only while IN_PROGRESS. Passenger may read fresh vehicle location only for their own CONFIRMED booking before ALIGHT; revoke after cancellation, absence, ALIGHT or trip termination, including direct API calls and Redis cache reads. PENDING users have no vehicle-location access. Passenger location is local unless needed for an explicitly authorized action; it is not uploaded as driver telemetry.

Use brief polling instead of introducing subscriptions; recheck authorization per read. Another user cannot enumerate codes, coordinates or operational evidence. Admin evidence access uses existing admin authorization and auditing. Keep expired location payloads out of responses. On reconnect fetch server state before enabling actions; local animations and notifications never establish BOARD/ALIGHT. Missing GPS blocks evidence-dependent actions with Vietnamese retry feedback; pre-boarding cancellation remains available. Report provider errors safely.

## Delivery slices and verification

Implement start plus tracking/progress plus in-progress approval as a coherent reviewable slice before exposing active approval: displaying a usable map and validating passed points are prerequisites. Later slices add code boarding/absence, then dropoff/finalization. Do not publish a partial driver UI that can start but cannot finish a real trip without clearly limiting test usage.

Focused regressions: owner authorization; exact start-time boundaries and start/no-show race; retries; stale/out-of-order/loop GPS; passed pickup versus appointment expiry; retained cancellation eligibility; cancellation/BOARD race; code brute-force prevention and privacy; booked-seat cost conservation with partial attendance/absence; grouped ALIGHT-before-BOARD capacity; completion rollback; revoked location access; reconnect and foreground-only map behavior. Native two-device acceptance remains required; unit tests do not prove GPS or OS push behavior.

## Review requested

Approve the journey and proposed thresholds, code policy, minimal retention and polling architecture above before writing an implementation plan. This document is not an implementation-complete claim and does not authorize commits or deployment.
