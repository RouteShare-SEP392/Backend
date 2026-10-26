# Driver next-stop actions and journey review UX

Date: 2026-10-25
Status: Written design approved by the user on 2026-10-25. Implementation plan awaiting review. No implementation claim.

## Intent and constraints

Let a driver understand the next pickup/dropoff/rest without opening long booking details, act on the correct booking while stopped and advance through the itinerary. Let both roles review an actual journey with little typing. Extend the existing native map/sheet, RatingPicker and approved active-trip design. No Web work or navigation SDK changes.

## Approaches and selection

Selected: map-first, next-stop card, expandable ordered itinerary and contextual booking actions. The user agreed the route order determines the active task; selecting another marker is informational, never a silent reorder. Co-located dropoffs precede pickups, confirmed separately.

Alternative: a full booking list as the main operational screen exposes more actions but hides route context. Alternative: freely select/reorder the active customer conflicts with the agreed route order and ETA/capacity rules. Keep the existing map and saved geometry.

For reviews, the user chose separate per-passenger entries in one driver screen, with one send action, rather than a shared star rating for everyone.

## Driver operational screen

- Show only the driver's fresh blue GPS dot plus route and service pins, not a separate car icon. Passenger car tracking remains on the passenger screen.
- Emphasize the next ordered service point; later points remain visible with smaller emphasis. Compact sheet shows action type, customer/party, address, distance, appointment and ETA. Preserve manual pan and explicit recenter.
- Expanding the sheet shows ordered groups and requests; inspecting another stop does not change the active task. New requests increase the red badge without automatically covering the map.
- Pickup sequence: approaching -> verified nearby arrival -> "Đã đến điểm đón" -> four-digit passenger-code entry -> server-confirmed BOARD. The driver never receives the code from a query. Retain early-arrival appointment waiting, online verification and no bypass.
- Dropoff sequence: prior BOARD -> verified nearby saved dropoff -> "Xác nhận trả khách" -> server ALIGHT. Do not mark onboard customers delivered just because GPS passes the point. After a successful response, advance to the next unresolved task; on timeout refetch authoritative state before retrying.
- Same-location group: show dropoffs before pickups, with explicit customer/booking and booked seats on each action. Prevent a pickup from consuming capacity before required alighting is recorded.
- Rest and trip-completion actions follow the existing active-trip spec. Keep blocked actions visible with a brief Vietnamese reason when GPS is stale, outside proximity or an earlier task is unresolved. Do not encourage modal input during driving.

## Passenger reviews

After server ALIGHT, offer a dismissible review popup with explicit 1–5 stars, optional selectable quick feedback, optional free text, "Gửi đánh giá" and "Để sau". No default star value or auto-selected praise. Quick examples: "Tài xế nhiệt tình", "Xe sạch sẽ", "Ngồi thoải mái", "Lái xe an toàn". Selections aid input and do not assert facts the passenger did not choose.

If offline, the invitation is retained server-side for a later app opening. Automatically prompt once per booking; acknowledgment/dismissal prevents repeated auto-popups, and booking detail retains a manual review action. Do not auto-acknowledge an invitation merely because a background request fetched it. Proposed presentation detail: defer an invitation while login, another modal or a critical operational action is active; show at the next suitable Home/booking-detail foreground state.

Eligibility is ALIGHT, independent of payment and the driver's remaining route. A review targets the driver for that booking, not other passengers. If the customer has already reviewed, show the recorded outcome instead of a new form.

## Driver reviews

After successful trip completion, show an optional list of eligible boarded booking holders. Each entry has its own stars, selectable suggestions ("Đúng giờ", "Lịch sự", "Giữ vệ sinh") and optional comment. Show booked seats, for example "Đặt 2 chỗ", but review the holder account once for that booking, not unidentified companions.

One "Gửi đánh giá" submits only entries with explicitly selected stars. Skip unrated entries; do not give all passengers a common default score. Exclude canceled/absent bookings. Failures preserve entered values and show which submission needs retry; never claim reviews were saved locally as if the backend accepted them.

## State, authorization and delivery boundaries

Reuse existing review/booking-holder ownership contracts and uniqueness on booking/reviewer, checking the actual database schema at implementation time rather than treating DBML as deployed SQL. PostgreSQL owns reviews and invitation acknowledgment. Authenticate reviewer from JWT; derive counterparty from booking/trip and verify ALIGHT/completed-trip eligibility. Enforce 1–5 stars and deduplicate retries and driver batch sends. Do not expose another passenger's private review form/data.

Keep selectable phrases as a small Vietnamese per-role catalog, not extra star dimensions or a new configuration subsystem. Review submission does not modify booking fare, payment or no-show fault. Existing mobile local-store rating actions are legacy presentation, not a substitute for backend persistence.

BOARD/ALIGHT and trip completion do not exist in slice 1 yet: implement operation prerequisites before enabling review invitations. Reviews are a dependent deliverable after pickup/dropoff operations, not an assertion that slice 2 alone completes all journeys.

## Verification and non-goals

Focused checks: next-task ordering, same-point ALIGHT-before-BOARD, wrong-booking action protection, lost-response retries, early/stale GPS behavior; stranger access, absent/unboarded exclusion, ALIGHT passenger eligibility before trip completion, driver completion eligibility, per-booking-holder deduplication, skipped unrated batch entries, offline invitation recovery and once-only acknowledgment. Native acceptance covers map visibility, sheet interactions and no automatic popup covering driver navigation.

Do not add unrelated review moderation, public-display timing policies, penalties, payment execution or a fresh chat system in this change. Those policies are not inferred from this UX decision. All UI copy remains Vietnamese; no automatic commits/push.
