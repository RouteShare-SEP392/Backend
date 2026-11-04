# Recurring publication and published-trip changes

## Intent and scope

Let drivers reuse a weekly trip template, explicitly publish the selected dates in the next seven days, and safely change or cancel published trips. Protect passenger appointments, retain evidence for admins, and reuse current route, capacity, lifecycle and notification contracts.

This document describes planned behavior. It does not claim that recurring publication, published-trip edits or the admin views are implemented. No code, migration, commit, push or deployment is authorized by design approval alone beyond the user's explicit implementation instructions.

## Chosen approach

One synchronous API call publishes the entire confirmed batch, with at most seven dates and one database transaction. Publication is not deferred to a nightly generator or split into per-day BullMQ generation jobs. Reuse saved route geometry/travel metadata rather than requesting a separate route for every date.

Existing BullMQ trip lifecycle recovery and transactional inbox/push outbox remain responsible for their current work. PostgreSQL is authoritative for publication, revisions, cancellation and idempotency; queues do not establish business state.

## Recurring template and seven-day preview

- A template contains the weekly weekdays, Vietnam departure time, saved validated route/rest pattern, vehicle, offered seats, sharing rate, approval mode and applicable publication fields.
- Every publication batch requires a fresh driver preview and confirmation. Enabling a template never authorizes unattended publication of future batches.
- The preview window is tomorrow through today + 7 inclusive in `Asia/Ho_Chi_Minh`, with explicit start/end dates. Only selected weekdays are candidates; seven calendar days do not imply seven trips.
- Drivers may deselect individual dates for that batch without changing the weekly template. An omitted unpublished date is not a canceled trip or no-show.
- Each preview date identifies its intended time and publication eligibility. Explain driver/vehicle conflicts, including the existing 30-minute buffer, using only authorized conflict details. Never silently shift times.
- Existing occurrences are identified to prevent duplicate publication. Canceling one dated occurrence prevents automatic regeneration for that template/date; it does not cancel other dates.
- Editing a template does not modify already-published occurrences or their bookings. There is no automatic extension after a confirmed batch ends; existing trips remain valid when the next batch is not confirmed.
- Template-stop and batch-reminder controls must not silently cancel published trips. Reminder timing and bulk cancellation are not required for this publication slice.

## Atomic batch confirmation

1. Authenticate the owner and validate the template/preview version, selected dates and current Vietnam horizon.
2. Acquire a consistent driver/vehicle schedule lock shared with one-off publication and relevant trip changes. Recheck eligibility, schedule conflicts, published occurrences and all selected-date policies.
3. If any selected date is invalid, create no trips. Return dated issues so the driver can correct/deselect dates and confirm again. Preserve a distinguishable blocked/failed attempt for admin inspection without recording fictitious trip cancellations.
4. Otherwise create all trips, stops, route legs, reservation legs, pricing snapshots and occurrence links transactionally using the existing publication rules. Persist an idempotent batch result containing the generated trip IDs.
5. After commit, schedule existing lifecycle jobs. The UI shows a single batch result with links to the posted trips. Never report successful publication before commit.

A passenger-scoped booking key must not be reused for this operation. Publication uses an owner-scoped operation key and validated request fingerprint: identical retries return the saved batch; conflicting reuse fails. Database uniqueness protects a template/date across concurrent confirmations. An explicit replacement updates the occurrence's current-trip reference while retaining the canceled original, so uniqueness does not block a legitimate replacement.

## Published-trip editing boundary

- Vehicle, offered seats and the published per-km sharing rate cannot be edited after publication. A different rate requires cancellation and a new publication with affected-passenger notices.
- Route and schedule edits apply only before trip start. Active navigation is not editable through this workflow.
- Validate ownership, driver/vehicle eligibility and expected trip revision under locks. A stale preview must be refreshed; do not overwrite a concurrent booking/start/cancel/change.
- Route and out-of-tolerance schedule changes are replacements, not mutations of the old itinerary. Create the validated replacement and cancel the old trip/bookings atomically; failure leaves the old trip intact.

## Route changes and replacement

- Route changes, including itinerary/rest changes affecting passenger travel, cancel all active PENDING/CONFIRMED bookings on the original trip and create a linked replacement.
- Before confirmation, show the number of affected requests and confirmed bookings.
- Assign `DRIVER_ROUTE_CHANGED` automatically to the trip/booking cancellation evidence; allow an additional explanation.
- Notify both parties using the existing transactional notification flow. Explain that the driver changed the route and provide an authorized replacement-trip link.
- Passengers review the new journey, times, availability and fare and submit a new booking request. Do not automatically transfer seats, approvals, accepted appointments or booking idempotency keys.

## Schedule changes

- The server owns a typed schedule-change tolerance setting, default 30 minutes. Validate and document it in the system-settings catalog during implementation.
- Compare the absolute proposed departure against the original published departure, in both earlier/later directions. Intermediate edits never reset this baseline. Exactly the tolerance is permitted; a larger difference requires replacement.
- Within tolerance, retain the trip and active bookings. Shift route-leg times, stop arrivals/departures and current pickup/dropoff appointments by the same delta; keep geometry, travel durations and rest durations unchanged.
- Revalidate minimum departure lead time and schedule conflicts before saving. Maintain consistent search projections, PENDING deadlines and lifecycle job deadlines. Never revive a request already expired under its authoritative deadline.
- Retain each booking's original accepted pickup appointment for audit/display. A booking made after a previous trip edit has its own accepted baseline. Search preference and live GPS ETA never become the appointment baseline.
- Highlight the current appointment, with small copy such as `Muộn hơn 20 phút so với giờ hẹn 08:20`. The annotation compares against that booking's original accepted appointment. Each change notification also shows the immediately previous time and the new time.
- Notify affected PENDING/CONFIRMED passengers. Affected confirmed passengers can cancel before boarding without automatic fault; retain a cause identifying the driver schedule change.
- Beyond tolerance, show the cancellation impact and require explicit driver confirmation. Cancel the original trip/bookings and create a linked replacement atomically with `DRIVER_SCHEDULE_CHANGED`.
- Preserve terminal booking records and previously delivered notifications. A repeat request for the same committed edit must not generate duplicate revisions/notices.

## Ordinary driver cancellation

- A driver can cancel a published trip before the first verified BOARD, with a required reason. This also covers an active trip that has not boarded anyone.
- Recheck trip/boarding state under the same trip lock used by boarding/start. If any BOARD has occurred, this scope adds no normal cancellation action; existing onboard interruption policies remain separate.
- Record `DRIVER_CANCELLED` and the supplied explanation. Atomically cancel the trip and active PENDING/CONFIRMED bookings; keep the original itinerary and records for history.
- Persist both parties' inbox notices and push intents with state. Phone push is best effort. Revoke canceled passenger tracking and boarding-code access through authoritative state, and perform cache/job cleanup after commit.
- Terminal retries are idempotent. Old lifecycle jobs must recheck current state/deadlines and must not record no-show for a canceled or rescheduled trip.

## Admin oversight and evidence

- Driver actions take effect without per-action admin pre-approval. Admin handles reports and reviews evidence afterward; no automatic cancellation penalty is introduced.
- Expose owner-authorized/admin views of templates, dated batches and occurrences; distinguish posted, omitted, conflicting and blocked/failed publication outcomes.
- Retain actor, operation time, operation key/revision, typed reason, explanation, before/after values, original schedule baseline, applied tolerance, affected bookings and original/replacement links.
- Let admins inspect repeated edits/cancellations and cancellations affecting confirmed passengers. Do not introduce arbitrary near-departure/frequency fault thresholds.
- Display notification inbox persistence, push-provider acceptance and failures separately. Provider acceptance is not proof of phone delivery or reading.
- Admin UI belongs in the admin application; the driver/passenger implementation remains native mobile. Concrete API/data projections must preserve existing media/GPS ownership restrictions.

## Required consistency and acceptance cases

- Selected dates match the explicit Vietnam calendar window, weekdays and omitted dates; there are no phantom trips on every day.
- Double confirmation, timeout retry, overlapping windows, concurrent one-off publication and Redis loss cannot duplicate an occurrence.
- A conflict arising after preview blocks the whole batch without partial trips or success notices.
- An expired/suspended driver or invalid vehicle blocks publication without silently changing the draft.
- Template edits leave published occurrences intact; canceled dates never regenerate automatically.
- Route replacement or an over-tolerance edit either completes fully or leaves the old trip/bookings intact. Concurrent booking confirmation/start/edit/cancel is serialized safely.
- Repeated small time edits are measured cumulatively from the original departure. Booking annotations use the booking's own accepted baseline, including bookings created after earlier edits.
- Search times, appointments, pending expiry and no-show scheduling remain consistent after retiming; terminal requests are not resurrected.
- Boarding racing cancellation cannot leave a boarded party on an ordinarily canceled trip.
- Both pending and confirmed passengers can identify the cause and replacement; requesting again requires a fresh preview and capacity check.
- Admin evidence and notification state survive queue/provider failures without implying fault or delivery.

Implementation requires additive migrations and focused local tests. Do not apply cloud migrations or restart user servers without task authorization. Native driver/passenger and admin acceptance are required before release readiness can be claimed.
