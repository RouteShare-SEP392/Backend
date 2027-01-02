# System settings catalog

This file is the handoff checklist for server-owned product configuration. Update it whenever a feature starts depending on a configurable policy. The runtime registry in `src/modules/settings/settings.registry.ts` remains the source of truth for implemented keys, defaults, and validation.

## API contract

The backend exposes one typed configuration API rather than one endpoint per key:

- `appSettings: AppSettings!` requires an authenticated user and returns effective values.
- `adminSystemSettings: AppSettings!` requires `ADMIN` and returns the same effective values for administration.
- `updateSystemSettings(input: UpdateSystemSettingsInput!): AppSettings!` requires `ADMIN`; omitted fields keep their current row or default and supplied fields are atomically upserted.

Clients use GraphQL fields only. Database keys are internal and administrators cannot create arbitrary keys. A missing row uses the registry default. An invalid stored value or a database/query error fails visibly; it must not silently fall back.

The passenger assistant reads the effective platform fee, default and maximum search radius, maximum rest wait and minimum departure lead through SettingsService. Its read-only replies explain the scope of each value and preserve policy snapshots on published trips.

## Implemented settings

| GraphQL field | Internal DB key | Default | Validation | Current consumers |
|---|---|---:|---|---|
| `minCostPerKm` | `min_cost_per_km` | 800 VND/km | finite number, greater than 0, and no greater than `maxCostPerKm` | trip creation price validation |
| `maxCostPerKm` | `max_cost_per_km` | 2,500 VND/km | finite number, greater than 0, and no less than `minCostPerKm` | trip creation price validation |
| `defaultSearchRadiusMeters` | `default_search_radius_meters` | 5,000 m | integer from 500 to 5,000 | trip search when the client omits pickup/drop-off radius |
| `defaultSearchTimeWindowMinutes` | `trip.search_time_window_minutes` | ±60 min | integer from 15 to 360 | search pickup-time window when omitted; never rewrites an accepted appointment |
| `bestMatchRadiusMeters` | `trip.search_best_match_radius_meters` | 2,000 m | integer from 500 to 5,000 | both endpoints must pass for the best-match badge; does not widen eligibility |
| `tripEditCutoffMinutes` | `trip.edit_cutoff_minutes` | 30 min | nonnegative integer within GraphQL Int range | published route/time edit cutoff against both current and proposed departure; no booking-count exception; cancellation remains separate |
| `tripScheduleChangeToleranceMinutes` | `trip.schedule_change_tolerance_minutes` | 30 min | nonnegative integer within GraphQL Int range | published-trip cumulative schedule edits and impact previews; admin policy panel |
| `minDepartureLeadMinutes` | `min_departure_lead_minutes` | 15 min | integer from 1 to 1,440 | trip creation minimum lead time; recurring today/next-week selection uses this same threshold |
| `maxStopWaitMinutes` | `trip.max_stop_wait_minutes` | 30 min | integer from 1 to 1,440 | trip preview/creation and persisted stop-wait snapshot |
| `maxWaypointDistanceMeters` | `trip.max_waypoint_distance_meters` | 1,000 m | 0 or integer from 100 to 5,000 | 0 disables the baseline distance limit; positive values constrain rest stops in previews and publication |

Recurring template previews/publication revalidate the saved price, actual rest waits and original A-B corridor against current settings. Different policy snapshots alone do not invalidate a template. New templates retain server-owned baseline geometry; tightening a legacy template's corridor without baseline evidence requires route reconfirmation. Existing published trips retain their saved prices, schedules and snapshots. Metadata-only edits reuse saved route geometry.

`maxSearchRadiusMeters` is a read-only safety ceiling of 5 km.

## Active-trip settings implemented in slice 1 (development acceptance)

The fields below are in the typed API/registry and consumed by ingestion, progress checks and mobile scheduling. Missing rows use validated defaults; migration 1792972800000 seeds rows without overwriting admin values. The active-trip feature remains development-only pending native acceptance of the operational flow.

| GraphQL field | DB key | Default | Bounds |
|---|---|---|---|
| activeUploadSeconds | active.upload_seconds | 5 s | 5–60 |
| activeStationarySeconds | active.stationary_seconds | 15 s | 5–60 |
| activeViewerPollSeconds | active.viewer_poll_seconds | 5 s | 5–60 |
| activeGpsMaxAgeSeconds | active.gps_max_age_seconds | 30 s | 10–120 |
| activeGpsFutureSkewSeconds | active.gps_future_skew_seconds | 5 s | 1–10 |
| activeGpsAccuracyMeters | active.gps_accuracy_meters | 50 m | 5–100 |
| activeProximityMeters | active.proximity_meters | 150 m | 50–500; arrival/BOARD/ALIGHT/rest/completion |
| activeOffRouteMeters | active.off_route_meters | 100 m | 50–500 |
| activePassedPickupMeters | active.passed_pickup_meters | 100 m | 50–500 |

All are integers. Stationary interval must be >= moving interval and < GPS max age; off-route/proximity radii must be >= usable accuracy. Max-age/current quality gates govern location reads and active approval. Confirmation requires two usable samples before automatically rejecting a passed request. Moving upload max speed and projection uncertainty tolerances are conservative engine safety bounds, not ETA guarantees.

## Operational policies

- New operation GPS evidence: 30 days unless dispute-held; bounded shared lifecycle cleanup preserves BOARD/ALIGHT milestones. Legacy evidence without a recorded retention deadline is preserved for explicit review, not silently erased.
- Proximity actions consume `activeProximityMeters` with fresh accurate GPS and the correct ordered route occurrence.
- Boarding security: four digits and five failures per five minutes, distinct Redis namespace (strict Redis); authenticated code reads are limited to 60 per minute per passenger. These remain fixed security behavior rather than arbitrary admin-adjustable values.

## Feature implementation checklist

When a new flow needs server-owned configuration:

1. Add the requirement to this catalog while designing the flow, including units, default, bounds, relationships, consumer, and whether admin/app clients need to see it.
2. Add the typed registry entry, GraphQL output/update fields, validation, idempotent seed migration, and focused tests in the same implementation slice.
3. Read one settings snapshot per request/transaction and persist policy snapshots when later admin changes must not rewrite existing business records.
4. Update this table from planned to implemented only after the runtime consumer and API are both present and verified.

The seed migration is recovery/bootstrap behavior only: `ON CONFLICT DO NOTHING` fills missing rows without overwriting administrator values. Deleting rows is therefore safe for runtime reads because defaults apply, but running migrations does not rerun an already-applied migration; use the admin mutation or an explicit idempotent recovery migration to persist rows again.

### Booking settlement fee

`platformFeePercent` → `platform_fee_percent`: default 10, range 0–100, up to two decimals. Read on publishing and snapshot `trips.platform_fee_percent_snapshot`; settlement applies that snapshot per booking to the finalized base fare. The approved pricing rule adds the resulting fee before applying the driver-funded discount. The platform retains the full fee. Admin changes do not rewrite published trips. Migration seeds the missing row without overriding admin values and initializes previously unsnapshotted trips to the initial 10% policy. Proximity and four-digit boarding security now have runtime consumers; active-trip release remains gated on native acceptance.

### Notification push delivery (technical constants)

Implemented in the shared PostgreSQL/BullMQ path: immediate enqueue, recovery every 30 seconds, batches of 100, worker concurrency 5, 120-second renewable leases, five sends per device/generation, exponential retry from 2 seconds plus jitter, and a 24-hour push deadline. Failed Redis job retention is 7 days/10,000 jobs; persisted device outcomes remain in PostgreSQL. These are technical delivery constants, not new editable system settings; no policy snapshot or GraphQL configuration fields are introduced. Firebase SDK transport retries may perform multiple HTTP requests inside one counted worker send.

### Planned per-booking dropoff finalization

The draft `docs/superpowers/specs/2026-10-28-journey-completion-fare-settlement-design.md` moves consumption of the published `platformFeePercent` snapshot from whole-trip finalization to per-booking ALIGHT finalization. This is planned, not implemented; no new setting, seed or admin field is introduced. Early-dropoff coverage applies fees only to newly assigned base cost; fully covered zero bookings add no duplicate fee. Driver fee-remittance scheduling is outside this slice.

## Recurring configuration

The typed registry provides defaults and validation for transactional ADMIN updates. Publication snapshots the priority deadline for each eligible recurring passenger.

| GraphQL field | Internal DB key | Default | Validation | Consumer |
|---|---|---:|---|---|
| `recurringPassengerPriorityMinutes` | `recurring.passenger_priority_minutes` | 360 min | positive integer within GraphQL Int range | recurring passenger priority in both enrollment modes at publication |

Persist the applied priority deadline for each eligible dated enrollment when publishing. Configuration changes affect new publication only and do not shorten a previously announced deadline. FE consumes the typed server contract; authorization and transactional admin updates follow the existing settings API. The priority deadline is capped at scheduled trip departure; actual start/cancellation ends remaining priority immediately. The configured duration never authorizes booking on an active/terminal trip.

### Recurring driver scheduling configuration

The daily scheduler reads these settings for reminder and automatic publication checks.

| GraphQL field | Internal DB key | Default | Validation | Consumer |
|---|---|---|---|---|
| `recurringDriverCheckLocalTime` | `recurring.driver_check_local_time` | `18:00` Vietnam time | strict `HH:mm`, 00:00 through 23:59 | daily template due schedule, automatic publication and reminder checks |
| `recurringDriverReminderLeadMinutes` | `recurring.driver_reminder_lead_minutes` | 2880 min (48 hours) | integer 1 through 10080 (seven days) | reminder-only nearing-end evaluation with actual dates to review |

The reminder bound is an implementation validation choice within the approved seven-day horizon. Reminder-only is the default template mode; automatic publication requires explicit owner opt-in, and the initial batch still requires preview/confirmation. Admin writes remain authorized and transactional; mobile/admin clients use typed fields. Reschedule future checks after configuration changes without dropping unfinished work or extending existing priority deadlines. Technical retries never authorize dates beyond the confirmed seven-day horizon.

### Repeat passenger discount

The typed GraphQL field `repeatPassengerDiscountMaxPercent` uses the internal key `repeat_passenger_discount_max_percent`. It defaults to 30 when absent and accepts multiples of 5 from 5 through 100. Validate that the maximum is a multiple of 5 on admin-only transactional updates. Enforce the current limit on driver discount writes. Enabled discount choices start at 5%. The number of eligible saved passengers is unlimited. For enabled discounts, new bookings use the lowest of the saved driver rate, the current cap, and 100% minus the snapshotted trip platform fee rounded down to a multiple of 5 percentage points. A resulting rate of zero means no discount applies. Cap changes preserve the saved rate, so raising the cap can automatically restore a higher effective rate for new bookings. Existing booking discount snapshots are preserved. Show the effective discount before booking confirmation and both the saved and effective rates in “Khách quen” when they differ.

- If a save exceeds the current cap, reject the write and return the current cap. Keep the form open, refresh the allowed rates, and require the driver to select a valid rate before saving again.

- `recurringDriverReminderExpiryMinutes` (`recurring.driver_reminder_expiry_minutes`) defaults to 2880 minutes, valid integers 1 through 10080. Expired queued publication reminders are obsolete and do not change template registration availability.

### Booking chat send window

- bookingChatSendGraceMinutes uses chat.booking_send_grace_minutes, accepts integers 0 through 2147483647 and defaults to 120 minutes. Applies after verified ALIGHT or breakdown termination while the passenger is onboard. Pre-boarding cancellation or recorded absence closes sending immediately. Snapshot the send cutoff at the qualifying event. Setting changes apply to future qualifying events.

### Chat message retention

- chatMessageRetentionDays uses chat.message_retention_days, accepts integers 1 through 10000 and defaults to 30 days from the time each message is sent. Applies to booking and recurring enrollment chat, including open conversations. Record each message's expiry when it is accepted. Retention setting changes apply only to new messages. Selected ADMIN evidence copies expire 30 days after capture independently of original message expiry.

### Wallet thresholds

- `walletMinWithdrawalVnd` (`wallet.min_withdrawal_vnd`) defaults to 10,000 VND and accepts integers from 1 through 2147483647. Apply the configured minimum at submission. Later changes apply to new requests.
- `walletMinPublicationBalanceVnd` (`wallet.min_publication_balance_vnd`) defaults to 50,000 VND and accepts integers from 0 through 2147483647. Exclude pending withdrawals when checking the available balance at publication. Later balance or setting changes preserve existing published trips.

### Booking wallet payment rollout

- Booking wallet eligibility is derived from verified wallet records and the booking scope. Apply the wallet migrations before deploying the feature, then release the compatible mobile and Admin clients.

### Booking pickup surcharge

`booking_pickup_surcharge_vnd` stores a whole-VND amount, seeded at 2,000 without overwriting existing values. The typed setting is `bookingPickupSurchargeVnd` and accepts integers from 0 through 2147483647. New passenger-confirmed bookings on verified-boarding trips snapshot the accepted amount. Include it in wallet quotes and the payable after verified boarding. Credit the full surcharge to the driver outside the platform fee and trip discount. Existing bookings and automatic recurring enrollments without surcharge consent retain zero.

## Route matching

Admin Web exposes the three search controls above (default radius, pickup window and best-match radius) and the two limits below. All five live in system_settings. Sampling, heading tolerance, scanning, provider budgets and cache policy are maintained in [Backend configuration](../src/core/route-matching.config.ts).

| GraphQL | DB key | Default | Range |
|---|---|---:|---|
| `searchTripLimit` | `trip.search_trip_limit` | 100 | 1–100 |
| `meetingStopSuggestionLimit` | `trip.search_meeting_stop_suggestion_limit` | 3 | 1–6 |

The initial suggestions include the selected stop at each end. Expansion retains all eligible choices.

- trip.schedule_conflict_buffer_minutes — Thời gian nghỉ tối thiểu giữa hai chuyến của cùng tài xế hoặc xe, tính bằng phút, cho phép 0.
- recurring.max_time_slots_per_day — Số khung giờ tối đa mỗi ngày trên một mẫu, tối thiểu 1.
