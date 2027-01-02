# ================================================================================

- Assistant account reads reuse existing owner authorization. Return ordinary data in chat and sensitive summaries with links to protected screens.
- In-chat driver publication is limited to single trips. Confirm a complete route preview explicitly and reconcile retries to the same persisted trip. See the [assistant account data design](../docs/superpowers/specs/2026-11-28-assistant-owner-data-design.md).

- Assistant history and upcoming reads require explicit consent and default to both owned driver trips and passenger bookings. A requested role limits the query and cards to that role.

Commit convention (confirmed 29/10/2026): use natural English Conventional Commit messages and separate verifiable features with their focused tests. Fare finalization, receipt collection, voluntary early dropoff and breakdown should not be bundled into a single feature commit.
# ROUTESHARE — MASTER ARCHITECTURE & DOMAIN SPECIFICATION (LIVING DOCUMENT)

AI assistant: NestJS owns dialogue, Redis sessions, authenticated reads and durable booking confirmation. Internal FastAPI interprets Vietnamese. Reuse authorized passenger queries for consented upcoming and historical bookings. See the [workspace assistant design](../docs/superpowers/specs/2026-11-25-ai-assistant-local-design.md).
# ================================================================================
# Primary Source of Truth for RouteShare Architecture, Business Logic, and Schema.
# Academic Capstone Project (2026 - 2027) | Vietnam Market | 4-5 SE Students.
# ================================================================================

## 1. PROJECT IDENTITY & CORE BUSINESS PRINCIPLES

### 1.1 Non-Negotiable Core Identity
- **NOT A RIDE-HAILING / TAXI CLONE**: RouteShare is NOT Grab, Uber, or Xanh SM. It is a cost-sharing carpooling platform for private vehicle owners traveling on planned trips with empty seats.
- **Stop-Based Overlap**: Matching is strictly based on overlapping route segments and stops (PostGIS LineString and Point buffer).
- **Proportional Segment Cost Allocation**: Passengers only pay their proportional share for the exact route segments they travel.
- **Driver Settlement & Platform Fee**: The platform fee is added to the booking base before applying the driver-funded discount.
- **Dynamic Actual Occupancy Sharing**: Cost sharing is calculated per trip leg using actual \`BOARD\` / \`ALIGHT\` events recorded during the ride. Final fare is locked after actual occupancy is known.

---

## 2. SYSTEM ARCHITECTURE & TECH STACK

- Runtime UI and services must not fabricate trips, bookings, messages, personal places/contacts, balances, fares, upload URLs or successful provider actions. Use real API/user-entered data or explicit unavailable/empty states. Approved exceptions: retain local frequent-route presets and prefilled search endpoints; these are not published trips or bookings. Unit-test doubles belong only to tests. SOS currently offers dialer assistance only; no simulated SMS, recording or admin alert. Unconfigured storage rejects upload/read requests instead of returning mock URLs.

- Recurring batches select exactly one nearest occurrence per chosen weekday in Vietnam time: include today only if its departure meets the configured minimum lead; otherwise use the same weekday next week. Never include both dates for one weekday or roll schedule conflicts forward. Server previews and transactional publication revalidate selected dates; expired previews require review, not silent substitution.

### 2.1 Backend Architecture
- **KYC review**: Driver and vehicle verification submission, automatic approval, and admin approval/rejection use synchronous services. Verification status changes do not emit domain events; validation and related profile/vehicle updates belong to the review services.
- A driver with an approved identity card and at least one approved license keeps KYC approval when an additional document is rejected. The decision still applies to that document; vehicle-specific license checks and driver-rights revocations remain in force.
- Creating a vehicle requires a compatible approved license. A new motorcycle has two seats including the driver. Registration review and publishing eligibility remain separate checks.
- **Event ownership**: Business statuses live in the owning module's `enums/`; notification work types live in its `events/`. Booking uses `BookingStatus` and `BOOKING_EVENTS`.
- **Module layout**: Keep services and their unit tests in `src/modules/<module>/services/`. Resolvers and module definitions stay at the module root; domain engines stay in `engines/` and queue processors in `queues/`. Trip services and their adjacent tests are grouped under services/publication, changes, recurring, active, lifecycle and search; TripsService and its tests remain at services/. Do not introduce extra Nest modules or barrel exports for these folders.
- **Trip service ownership**: TripsModule owns and exports TripRouteCandidatesService; BookingsModule consumes it without registering a second provider. Booking-owned trip completion/rest/breakdown orchestration lives under bookings/services/journey, while pure GPS/progress/ETA/action engines and their tests live under trips/engines. Notification IDs are generated by notifications/utils/lifecycle-notification-id; the active-trip Redis key is defined in trips/utils/trip-position-key. Keep their persisted formats stable and avoid importing utility functions from injectable services.
- **Trip change orchestration**: TripChangeService owns cancellation/preview/change transactions, lock order, database-clock cutoff checks, idempotency, revisions and audit. TripChangeItineraryService hydrates saved itineraries and checks frozen fields/route changes. TripChangeEffectsService uses the caller EntityManager for trip/booking changes and inbox/outbox persistence; helpers never create transactions or dispatch jobs. Delivery enqueue, code cleanup and lifecycle scheduling remain after the owning commit.
- **Lifecycle scheduling**: TripLifecycleSchedulerService owns lifecycle job enqueue and bounded recovery state. One-off publication, recurring publication and published-trip changes call it after commit; TripLifecycleProcessor calls it directly for recovery. TripsService does not own queue configuration or recovery cursors.
- **Modular Monolith + Event-Driven**: One NestJS codebase with API and worker entry points. Booking notification delivery may be asynchronous; RabbitMQ is not a mandatory project objective.
- **NO Microservices**: Do NOT split the backend into independent microservices.
- **Framework**: NestJS (TypeScript).
- **API Style**: GraphQL Code-First (Resolvers only translate requests, business logic lives in Services/Domain Engines).
- **Database**: TypeORM with Azure Database for PostgreSQL Flexible Server + PostGIS (Geometry & Spatial indexing).
- **Backend deployment contract:** CI on protected main publishes private GHCR images and passes the resulting digest to SSM deployment. EC2 uses its instance role to read runtime secrets from Parameter Store SecureString parameters. See deploy/README.md.
- **AI assistant deployment contract:** The Backend production workflow deploys the reviewed AI-assistant main commit and GHCR digest through SSM. EC2 runs FastAPI on the Backend Compose network in an independent project, reads assistant runtime credentials from a dedicated SecureString and holds the shared host deployment lock. Persist only healthy releases for rollback and boot recovery. See deploy/SETUP.md.
- **File & Media Storage**: Azure Blob Storage with SAS URL upload for KYC documents, vehicle photos, and user avatars.
- **Caching & Queues**: Redis for Phone OTP storage (5-minute TTL), BullMQ / Cron job queue for recurring trips, and search caching.
- Durable push direction and unified scope (confirmed 26/10/2026; implemented in source, database upgrade/native acceptance pending): booking state transitions and trip/active lifecycle notices persist both stakeholder inbox rows and push-outbox intents in the owning PostgreSQL transaction, then dispatch through BullMQ. This supersedes accepting the booking state-commit-to-enqueue loss gap. Provider/device delivery remains best effort; no device receipt is implied by FCM acceptance. Immediately attempt enqueue after commit; a 30-second DB scan recovers missed enqueue work (confirmed 26/10/2026). Normal delivery does not wait for the scan. Approved operational defaults: five send attempts per device with exponential backoff from 2 seconds plus jitter, a 24-hour send deadline with current-state relevance checks, and failed Redis-job retention of 7 days/10,000 jobs. Full approved design: `Backend/docs/superpowers/specs/2026-10-26-notification-push-outbox-design.md` (workspace-relative). Migration `1793155200000-AddNotificationPushOutbox` installs the new tables; apply pending migrations before restarting upgraded business writers. Notification runtime uses only the notification-push queue; the legacy booking queue producer/processor and their obsolete specs are removed (confirmed 26/10/2026). Cutover inspection found no waiting/active/delayed/paused/prioritized jobs, but one failed legacy job was preserved in Redis; inspect/reconcile it with the previous version before deployment if required, never silently discard it. Provider acceptance is recorded per device; attempts survive Redis loss. Administrative replay is an authorization-checked service boundary without a new UI or public endpoint.
- **Booking notifications (legacy implementation from 21/10/2026; target superseded 26/10/2026)**: Commit booking state and seat capacity first, then enqueue an immediate BullMQ job. The API hosts its processor, which idempotently persists one in-app notification for each stakeholder and sends best-effort Firebase push after commit. Retry transient job failures; a crash or Redis failure between booking commit and enqueue can lose the notification and is a legacy best-effort gap to be removed by the approved unified outbox design. No separate worker process is required.
- **Booking notification recipients (confirmed 20/10/2026; delivery revised 21/10/2026)**: Every committed booking state change creates an in-app notification for both the passenger and the driver, including the actor. This applies to PENDING, CONFIRMED, REJECTED, CANCELLED, and EXPIRED. BullMQ retries failed jobs and retains exhausted jobs for inspection; processing must not create duplicates. Phone push remains best effort.
- **Booking cancellation and rejection (confirmed 20/10/2026)**: Before the planned passenger pickup, a passenger may cancel a PENDING or CONFIRMED booking. A driver may reject a PENDING request or cancel a CONFIRMED booking. Cancellation/rejection after boarding belongs to a later workflow. Each successful transition emits its booking event and notifies both stakeholders.
- **Driver rejection UX and active-trip boundary (confirmed 21/10/2026)**: Driver rejection uses reason code DRIVER_DECLINED plus an optional short explanation. FE presents exactly three editable text suggestions, selecting the generic one by default; the driver may keep or edit it without having to type. Automatic capacity rejection uses SEATS_UNAVAILABLE and no driver explanation. EXPIRED derives from the planned pickup deadline and needs no driver input. In this release, booking requests and approval belong to a PUBLISHED trip's detail screen, with a pending count on the driver's trip list. Booking/approval while IN_PROGRESS and live navigation are a later design; do not imply they work now.
- **Booking estimate refresh (confirmed 20/10/2026)**: Compute `estimated_total_amount` at request creation from the requested party plus currently CONFIRMED occupants across the traveled partial intervals; other PENDING requests do not enter the expected occupancy. Recompute and persist the estimate when a manual request is confirmed, and show the changed estimate to the passenger. Neither estimate is a fixed payable fare; final settlement uses actual boarded occupancy after the trip.
- **Booking command idempotency (confirmed 20/10/2026)**: A booking creation mutation requires a client-generated `clientRequestId` UUID, unique per passenger. Retrying with the same ID and identical request returns the existing booking without reserving additional seats or emitting another event; reusing the ID with different input fails. Repeated transition commands do not emit duplicate events when the state has already changed.
- **Legacy booking migration (confirmed 21/10/2026)**: Preserve historical booking IDs, reviews, and recorded `total_amount` when upgrading the old stop-based schema. Backfill route intervals where the saved itinerary permits it; historical `booking_segments.segment_amount` remains 0 with `finalized_at` null because actual per-segment charges cannot be reconstructed. Abort and roll back the migration if a historical booking cannot be mapped. Do not infer or redistribute historical charges.

  | Table | Purpose | Key fields |
  | --- | --- | --- |
  | `notifications` | Persisted in-app notification for one recipient; booking uses its BullMQ payload ID and trip jobs use a stable ID per trip and notification type. Exactly one of `booking_id` and `trip_id` is set. | `id`, `event_id`, `recipient_id`, `notification_type`, nullable `booking_id`, nullable `trip_id`, `aggregate_version`, `title`, `body`, `created_at`, `read_at`; unique `(event_id, recipient_id, notification_type)` |
- **Map & Routing Subsystem**: 100% Goong Maps integration (Goong Places Autocomplete, Place Detail, Reverse Geocoding, and Direction API). Zero dependency on Mapbox/Google/OSRM to adhere strictly to KISS & YAGNI.
- **Event Bus Subsystem (\`src/core/events/\`)**:
  - Interface: \`IEventBus\` (publish, publishAll).
  - Default Active Adapter: \`InMemoryEventBusAdapter\` powered by \`@nestjs/event-emitter\`.
  - Base Event: \`DomainEvent\` (auto UUID v4 \`eventId\`, \`occurredAt\` timestamp).
  - Scope Rule: Domain events MUST ONLY be emitted for meaningful business milestones and asynchronous side-effects (notifications, audit, settlements, SOS). Never emit events for pure synchronous CRUD operations or queries.

### 2.2 Mobile & Web
- **Mobile**: React Native (Expo) + NativeWind v4 (TailwindCSS) + Apollo Client.
- **Web**: Next.js / React (Admin Management Portal).
- **UI Localization**: 100% Vietnamese strings, labels, and polite error messages.

---

## 3. AUTHENTICATION & SECURITY ARCHITECTURE (JWT + REDIS)

### 3.1 Native Phone, Email & Password Auth (Redis + Nodemailer)
- **Independent Auth**: RouteShare uses a native NestJS + Passport JWT authentication system (NO Clerk dependency).
- **Primary Identifier**: Email (`email varchar [unique, nullable]`) or Phone (`phone varchar [unique, nullable]`). Phone verification is deferred to later milestones when SMS gateway is integrated.
- **Direct App Access**: Both Google OAuth and Form Registration/Login navigate directly into the app upon completion without blocking onboarding modals.
- **Flexible Sign-in**: Users can sign in using either `Email OR Phone` + `Password`.
- **Password Security**: Bcrypt hashed password (`password_hash varchar [not null]`). Minimum 8 characters (`minLength >= 8`), no restrictive complexity rules needed.
- **Google OAuth 2.0 Integration**:
  - Sign in with Google verifies Google ID token via `google-auth-library` against backend Google Client Key.
  - Automatically syncs Google metadata: Full Name, Email, Avatar URL.
  - Automatically creates account for new Google users and logs them into the app directly without intermediary phone prompts.
- **Sign-Up Flow (2-Step Email Verification)**:
  - Step 1: User inputs Full Name, Email, Password, Confirm Password (NO phone number input on the sign-up form). Client calls `requestRegisterOtp(email)`. Backend verifies email uniqueness and sends a 6-digit numeric OTP via Nodemailer HTML template to the user's email, cached in Redis (`register:<email>`) with 5-minute TTL and 60-second cooldown.
  - Step 2: Screen displays dedicated 6-digit OTP input box (`maxLength={6}`). User enters OTP. Client calls `signUp({ fullName, email, password, otp })`. Backend strictly verifies OTP against Redis and creates user account with JWT `accessToken`.
- **Forgot Password Flow (3-Step State Machine)**:
  - Step 1 (Request OTP): User inputs Email. Client calls `requestForgotPasswordOtp(email)`. Backend generates 6-digit OTP, stores in Redis (`forgot_password:<email>`) with 5-minute TTL, sends via email.
  - Step 2 (Verify OTP): Screen displays ONLY the 6-digit numeric OTP input (`maxLength={6}`). User enters 6-digit OTP and confirms. Client calls `verifyForgotPasswordOtp(email, otp)`. Backend verifies OTP, deletes from Redis, and issues a 15-minute `resetToken` with `{ purpose: 'RESET_PASSWORD', email }`. Only upon successful verification does the UI navigate to Step 3.
  - Step 3 (Set New Password): Screen displays New Password & Confirm New Password inputs (min 8 chars). Client calls `resetPassword({ resetToken, newPassword })`. Backend validates `resetToken`, hashes new password via bcrypt, updates database, and confirms success.
- **OTP Verification & Redis Security**:
  - 6-digit numeric OTP stored in Redis with 5-minute TTL (`register:<email>`, `forgot_password:<email>`).
  - Strict daily limit: Maximum 5 OTP emails per day (24 hours / 86,400s) per email tracked in Redis (`daily_otp_count:${email}`).
  - Cooldown: 60-second cooldown between consecutive requests (`otp_cooldown:${email}`).
  - Frontend UI displays Resend button with a live 60s countdown timer on the OTP verification step.
  - Redis Service includes in-memory fallback for local dev when Redis container is not running.
- **Email Service**: Dedicated `MailService` using Nodemailer SMTP with branded, responsive Vietnamese HTML email template for OTP delivery.
- **Current User Context**: Always derive user from `@CurrentUser()` via verified JWT Bearer token context. Never trust client-supplied `userId`.
- **Guards Pipeline**: `GqlJwtGuard` (Authentication) must precede `RolesGuard` (Authorization: `ADMIN`, `USER`).

---

## 4. DATABASE DESIGN

Use the [RouteShare PostgreSQL ERD](docs/database-schema.dbml) as the canonical DBML for documentation. It groups identity and vehicles, journey operations, bookings and fares, wallets and driver fees, reviews, recurring trips, chat, support and notifications.

The ERD includes application tables used by runtime, reporting, audit or reconciliation. Legacy driver fee records remain available for reporting and balance reconciliation.

The support group contains booking and enrollment conversation reports and post-trip support cases. Trip interruption records belong to journey operations. Cash receipt confirmations are stored on bookings.

Use the [database upgrade and verification guide](docs/database-schema-and-upgrade.md) for migration procedures. The Backend migration chain and entities define the runtime schema. Use DBML for diagramming and documentation.

### Journey and booking

```mermaid
flowchart LR
    trips --> trip_legs
    trips --> bookings
    bookings --> booking_segments
    trip_legs --> booking_segments
    bookings --> booking_stop_events
    bookings --> booking_fare_allocations
    bookings --> booking_early_dropoff_quotes
    trips --> trip_operation_events
    trips --> trip_interruptions
    trips --> trip_changes
```

- **Core records.** Trips and fixed route legs define the offered journey. Bookings and booking segments identify the reserved passenger intervals. Booking rows store the finalized fare and cash receipt confirmation.
- **History and supporting records.** Stop events record boarding and alighting, operation events record rest-stop milestones, and fare allocations preserve the assigned cost by interval. Early-dropoff quotes, trip interruptions and trip changes preserve their respective requests or outcomes.
- **Background work.** Lifecycle jobs run in BullMQ. Durable user notices follow the inbox and push workflow below.

### Recurring trips

```mermaid
flowchart LR
    recurring_trip_templates --> recurring_trip_batches
    recurring_trip_batches --> recurring_trip_attempts
    recurring_trip_batches --> recurring_trip_occurrences
    recurring_trip_occurrences -->|current trip| trips
    recurring_trip_templates --> recurring_trip_enrollments
    recurring_trip_enrollments --> recurring_trip_enrollment_occurrences
    recurring_trip_occurrences --> recurring_trip_enrollment_occurrences
    recurring_trip_enrollment_occurrences -->|resulting booking| bookings
    recurring_trip_templates -.->|durable work| recurring_work_outbox
```

- **Core records.** Templates hold the reusable schedule. Batches group dated publication, occurrences identify template dates and enrollments hold the passenger scope. Enrollment occurrences record the per-date passenger outcome.
- **History and supporting records.** Template changes and enrollment changes retain revisions. Publication attempts retain outcomes. Enrollment exceptions retain skipped dates or ranges.
- **Background work.** The recurring work outbox stores durable work. Weekly notice runs and reminder expiries record scheduled notice execution and expiry.

### Support and notifications

The post-trip support schema in this ERD was verified against the configured database and is delivered by Backend PR #47. Apply that PR and its migrations before using those support tables and notification subjects on a main-based environment.

```mermaid
flowchart LR
    support_topics --> support_issues --> support_cases
    bookings -->|booking subject| support_cases
    trips -->|trip-wide safety subject| support_cases
    support_cases --> support_case_events
    support_cases --> support_case_evidence
    bookings --> booking_incident_reports
    recurring_trip_enrollments --> booking_incident_reports
    booking_incident_reports --> booking_incident_evidence
    support_cases -->|published result| notifications
    notifications --> notification_push_outbox --> notification_push_devices
    notification_push_outbox --> notification_push_replays
```

- **Core records.** Support cases track post-trip requests by booking or by trip for eligible driver safety reports. Topics and issues drive the intake form. Conversation reports record a booking or enrollment conversation concern. Notifications hold the recipient inbox.
- **History and supporting records.** Case events retain handling and published results. Case and conversation evidence retain selected messages under their respective expiry rules. Request aliases map retries to their accepted case.
- **Background work.** The push outbox and device rows track delivery attempts. Replay records audit operator actions.

Each diagram shows selected relationships. Labeled arrows describe domain links and processing intent. The canonical DBML specifies physical keys and cardinality.

## 5. CORE BUSINESS LOGIC & ENGINES

### 5.1 Route Matching Engine (Spatial PostGIS) & Schedule Conflict Invariant
1. **Trip Route Creation & Waypoints Support**:
   - External Routing API generates polyline $\\to$ PostGIS \`geometry(LineString, 4326)\`.
   - Stops stored as \`geometry(Point, 4326)\` with \`sequence_order\`:
     - Origin: \`sequence_order = 0\`, \`stop_type = StopType.ORIGIN\`.
     - Waypoints: \`sequence_order = 1..N\`, \`stop_type = StopType.INTERMEDIATE_STOP\`.
     - Destination: \`sequence_order = N + 1\`, \`stop_type = StopType.DESTINATION\`.
   - **Driver-selected stops and stopping responsibility**: Drivers may choose intermediate stops on the map and are legally responsible for compliance with traffic law; pickup/dropoff on motorway lanes is prohibited.
   - **Schedule Conflict Guard (30-minute buffer)**: Reject creation when the driver or vehicle already has a trip in \`PUBLISHED\` or \`IN_PROGRESS\` with an overlapping interval:
     \`[departure_time - 30 minutes, estimated_arrival_time + 30 minutes]\` (\`SCHEDULE_CONFLICT_BUFFER_MINUTES = 30\`).
2. **Passenger Search & Along-Route Overlap (Native PostGIS Query)**:
   - Confirmed 29/10/2026: remove passenger-history personalization, its behavior settings/profile API and optional JWT guard from this release. Public search continues to use explicit current-trip criteria and interval capacity. AI ranking, access-time scoring, route-coverage scoring and arrival-deadline search remain proposals requiring separate approval.
   - Search radius defaults to system settings and never exceeds 5 km. Query `trip_route_legs.geometry::geography` with `ST_DWithin` for both passenger-requested points, then project each candidate onto its own route leg. Retain leg sequence and `numeric(12,9)` fraction; coordinates alone are ambiguous on loops or crossing routes.
   - Require pickup before dropoff in route order and planned pickup time within the requested window. Interpolate travel time from the saved leg departure; saved driver-rest waits affect downstream times exactly once. Retain distinct time-qualified passage pairs internally. Order candidates by combined geographic distance, pickup time and route position. Check interval capacity across candidate pages before ranking the retained pairs by routed access distance. Return one match per trip. Do not discard alternatives before capacity checks. Return its snapped route points and minimum seat availability over the traveled interval. Bound results in SQL; do not filter all trips in Node.js.
   - Search is advisory. The later booking command reprojects and validates the selected point server-side, then rechecks capacity under the trip lock. Driver responsibility for safe/legal stopping remains unchanged.

### 5.2 Dynamic Seat Reservation & Overselling Prevention Invariant
- `trip_legs` is fixed one-to-one with `trip_route_legs`; `booking_segments` stores a booking's `[start_fraction,end_fraction)` overlap within each leg. No static leg `available_seats` exists. See the along-route foundation design.
- To prevent overselling, booking operations run inside a database transaction with a **Pessimistic Lock** on the trip record:
  \`\`\`sql
  SELECT * FROM trips WHERE id = $tripId FOR UPDATE;
  \`\`\`
- Manual approval creates a `PENDING` request without reserving seats. On driver approval, lock the trip, recheck capacity on every requested leg, and transition to `CONFIRMED` only if all legs have enough seats. Automatic approval performs the same capacity check and confirmation atomically.
- Set manual requests' `expires_at` to the passenger's saved planned pickup time. At or after that timestamp, a still-PENDING request transitions to EXPIRED and enqueues a best-effort notification job for both passenger and driver after commit; no seats are released because PENDING reserves none. Confirmation must check the deadline under the same trip/booking locks, even when expiry processing is delayed. Repeated expiry processing is a no-op after a state change; CONFIRMED passenger no-show is a separate workflow.
- Multiple pending requests may exceed capacity; pending requests do not guarantee a seat. After any booking becomes CONFIRMED, recheck each remaining PENDING request against CONFIRMED occupancy over its entire partial route interval under the same trip lock. Atomically transition only requests that no longer fit to REJECTED with reason `SEATS_UNAVAILABLE`; keep non-overlapping requests pending. Enqueue passenger and driver notifications after commit. If a confirmed booking later cancels, rejected passengers must create a new request; there is no waitlist or automatic reinstatement.
- Count only `CONFIRMED` bookings when enforcing seat capacity on every overlapping subinterval between pickup and dropoff. Sweep partial intervals; process alighting before boarding at a shared boundary:
  $$\\sum_{\\text{confirmed bookings}} \\text{seats\\_booked} + \\text{requested\\_seats} \\le \\text{trips.total\\_seats\\_offered}$$
  Only CONFIRMED bookings contribute to the reserved-seat sum.

### 5.3 Dynamic Cost Sharing & Operational Event Log
1. **Estimated Booking Fare**:
   - Initial booking shows \`estimated_total_amount\` based on current planned occupants.
2. **Operational Boarding Events**:
   - `booking_segments.seats_booked` records the fixed party size over that booking's partial leg interval. Derive actual passengers over each subinterval from BOARD/ALIGHT events; at trip finalization, sum subinterval shares into `segment_amount` and set `finalized_at`.
   - Passengers must travel with the full booked party. Drivers confirm pickup/dropoff for the whole booking without entering passenger counts; actual occupancy between BOARD and ALIGHT equals the booking's `seats_booked`. Booked seat counts cannot change after boarding. Events record the booking, location, time, and confirming user; passenger counts are derived from the booking.
   - Driver taps "Xác nhận đón khách" $\\to$ records \`BOARD\` event in \`booking_stop_events\`.
   - Driver taps "Xác nhận trả khách" $\\to$ records \`ALIGHT\` event in \`booking_stop_events\`.
3. **Trip Finalization Formula**:
   - **Approved 11/10/2026**: The driver-entered amount is the passenger-shared cost, excluding the driver's own contribution. `CostPerKm` is the per-km rate for this total share, not a per-km/per-person rate; the denominator includes only actual passengers on the segment, excluding the driver.
   - When trip finishes, calculate actual occupancy per leg:
     $$SubintervalPrice = \\frac{SubintervalDistance \\times CostPerKm}{\\text{ActualBoardedPassengersOnSubinterval}}$$
   - Segments without passengers incur no passenger fee and must not divide by zero. Passengers who do not board are excluded from the denominator. Estimates use expected passengers per segment; settlement uses actual passengers.
   - \`base_amount\`: sum of passenger's share across their boarded legs.
   - **Booking settlement**. Let `B` be the assigned booking base, `f` the snapshotted platform fee percentage, and `d` the snapshotted booking discount percentage. Compute `platformFee = B * f / 100`, `grossFare = B + platformFee`, `discount = grossFare * d / 100`, `unroundedPayable = grossFare - discount`, and `driverNet = payable - platformFee`. For new bookings, snapshot whole-VND rounding. Compute the fee and discount at full precision first, round base, fee and discount separately with 0.5 VND rounded up, then add rounded base and fee and subtract the rounded discount capped at their sum. Use that exact total for collection and receipts. Set driver net to the rounded payable minus the full fee. Keep allocation, fee and discount precision. Existing bookings retain their saved settlement policy. A zero assigned base produces zero fee and zero payable.
   - Booking \`fare_status\` transitions from \`ESTIMATED\` $\\to$ \`FINALIZED\`.

### 5.4 Payment & Settlement Flow

- Admin manages `platformFeePercent` through the existing system settings. Publication snapshots the rate for new trips; receipt collection uses the stored booking fee, not the latest setting. Reports aggregate actual recorded receipts and wallet entries in Vietnam time (hour/day/month buckets as appropriate).

- **Driver platform fee balance**: Separate prepaid fee ledger, not a passenger wallet, escrow, subscription, or payout. Carry balances across Vietnam calendar months; suggest a whole-VND top-up to reach VND 100,000. Accept extra top-ups mid-month; warn at VND 20,000 or below. Admin reconciles real bank deposits by unique bank reference. Charge the exact stored booking platform fee once in the receipt transaction for cash and VietQR, only for bookings requested on or after activation. Unpaid rides and QR creation do not debit the ledger. Allow a negative balance for existing commitments. Admin mode 0 warns only; mode 1 also blocks new single and recurring publication at balance <= 0 without changing existing trips. Day/week/month/quarter reports use Vietnam time and separate confirmed fare receipts, outstanding fares by alighting date, ledger fees and deposits. Adjustments are new signed entries with an actor and reason. Refund policy and bank onboarding for real funds require operational review before enabling collection.
- **Post-Trip Settlement**: After the trip finishes and the final fare is calculated, passengers pay via **VietQR, MoMo, or Cash**.
- RouteShare does not implement an internal wallet or escrow. \`payments.status\` records external provider state (\`PENDING\`, \`PAID\`, \`REFUNDED\`).

### 5.5 Recurring publication

- Runtime publication uses `recurring_trip_templates`, `recurring_trip_batches`, `recurring_trip_occurrences` and immutable `recurring_trip_attempts`.
- Drivers preview and explicitly confirm selected weekdays/dates using one nearest eligible occurrence per chosen weekday in Asia/Ho_Chi_Minh. A single synchronous transaction writes the whole batch, using saved route metadata and shared driver/vehicle schedule locks. No per-date generator, nightly publication or automatic extension is used.
- Owner-scoped request fingerprints and unique template/date occurrences prevent duplicate publication. Template schedule edits affect unpublished dates only. An omitted date is not a cancellation; a canceled occurrence remains associated with its date and is not regenerated.
- Lifecycle and notification recovery remain asynchronous. Apply additive migrations before upgraded writers; database concurrency and native acceptance are release gates.

### 5.6 Phone Verification & Soft Gate Architecture (SpeedSMS.vn)
- **SpeedSMS.vn Gateway**: Send real SMS OTP messages through SpeedSMS (`sms_type: 2` - OTP using a fixed customer-service sender).
- **Redis Security & Rate Limiting**:
  - Store the 6-digit OTP in Redis with a TTL of 300 seconds (5 minutes).
  - Enforce a 60-second resend cooldown (`phone_cooldown:<phone>`).
  - Limit SMS OTP requests to 5 per day per phone number (`phone_otp:<phone>`) to prevent spam and control SMS costs.
  - Dev Fallback: Print the OTP to the server terminal in local/dev when SMS credit or the token is unavailable.
- **Soft Gate**:
  - Email/Google users without a verified phone (`isPhoneVerified = false`) may still sign in/register and browse trips.
  - Show an amber reminder banner on Home with the Vietnamese action label "Xác thực ngay".
  - Block and redirect to `app/verify-phone.tsx` when the user taps "Đặt chuyến" or "Tạo chuyến xe".

### 5.7 Publish Trip & 100% Goong Maps Architecture
- **100% Goong Maps Subsystem**:
- **Shared Goong maps for Android dev client and web (10/10/2026)**:
  - **Map rendering**: `GoongInteractiveMap` uses MapLibre + Goong on Android and Goong JS on web; picker/preview must not silently switch providers. Keep the map instance when routes or panels change; iOS retains its existing implementation in this phase.
  - **Routing**: BE calls Goong Direction with `GOONG_API_KEY`; failures return Vietnamese retry messages rather than Mapbox or straight-line estimates. Cache namespace `route:goong:v2` separates older fallback data. FE uses only `EXPO_PUBLIC_GOONG_MAPTILES_KEY` and never receives the BE key.
  - **Vietnamese maritime territories**: Include markers for the Hoang Sa and Truong Sa archipelagos and Vietnamese waters (`vietnam-territories.ts`).
  - **Backend Module Architecture (`src/modules/maps/`)**: Group location/map logic in the dedicated `MapsModule`: `GeocodingService` (Goong Autocomplete, Reverse Geocode, territory matching, 7-day Redis cache), `RoutingService` (Goong Direction, 24h Redis cache), `GeocodingResolver`, and `RoutingResolver`. Keep `src/core/` infrastructure-only, without resolvers.
- **PostGIS Concrete Trip Entities**:
  - `trips`: Store `route_geometry` (LineString SRID 4326), `route_polyline`, distance, duration, shared seats, and status.
  - `trip_stops`: Store pickup/dropoff stops with `location` as `geometry(Point, 4326)` and a spatial `GIST(location)` index.
  - `trip_pricing`: Store `base_cost_per_km` and the total estimated shared fare.
- **Driver Soft-Gate & Business Invariants**:
  - Only KYC-approved drivers (`isDriverApproved === true`) may call `createTrip`, enforced by `RequireApprovedDriverGuard`.
  - The vehicle must belong to the driver and have approved registration (`verificationStatus === APPROVED`).
  - Maximum shared seats: $\text{seatCapacity} - 1$ (reserve one seat for the driver).
  - Departure must be at least 15 minutes after creation.
  - Shared pricing must comply with the non-commercial range: 800 - 2,500 VND / km / seat.
- **Cross-Platform Mobile Wizard**:
  - Four-step wizard in `app/(tabs)/publish.tsx`: 1. Vehicle/seats $\rightarrow$ 2. Route $\rightarrow$ 3. Shared fare preview (interactive `RouteMap`) $\rightarrow$ 4. Time/publication.

### 5.8 Trip Lifecycle Automation & Driver No-Show Invariant
- **Two delayed BullMQ jobs (scheduled at creation)**:
  - Job 1 (`departure_time - 15m`): Send a push reminder for the driver to prepare for departure.
  - Job 2 (`departure_time + 15m`): Check trip state in a transaction with a pessimistic lock (`SELECT ... FOR UPDATE`).
- **No-show and expiry handling**:
  - If `trip.status !== PUBLISHED`, skip; the job is invalid when the trip has already started or been cancelled.
  - If the trip has **NO CONFIRMED bookings**, expire remaining PENDING requests and transition to `EXPIRED`, notify the driver, and record `driver_violations` with type `EXPIRED_WITHOUT_PASSENGERS` without a penalty.
  - Admin trip history is read-only. Show the automatic expiry reason when the lifecycle record exists and no start was recorded; otherwise show that the reason is unknown. Driving outside the app does not establish a recorded start or change the recorded status.
  - If the trip **HAS CONFIRMED bookings**, trigger the driver no-show workflow:
    - Set `trips.status = CANCELLED` with `cancellation_reason = 'DRIVER_NO_SHOW'`.
    - Cancel all bookings with the Vietnamese reason `Tài xế không khởi hành đúng giờ`.
    - Send urgent passenger notifications with links to suggested alternative trips on similar routes.
    - Record a `driver_violations` entry (`violation_type = 'NO_SHOW_WITH_PASSENGERS'`).
    - Apply escalating driver penalties (`driver_profiles`):
      - Strike 1: Warning, a 24h publishing suspension, and a reduced completion rate.
      - Strike 2: A stronger warning and a 72h publishing suspension.
      - Strike 3: Revoke driver approval (`isApproved = false`), requiring manual admin review.
- **Admin Compliance & Risk Monitoring Portal**:
  - **Driver Health Scorecard**: Show completion rate, self-cancellation rate, no-show rate, current strikes, and `suspended_until` on the driver profile.
  - **Problematic Trips Feed**: Admin Dashboard filters booked trips with `status IN ('CANCELLED', 'EXPIRED')` for customer-service intervention.
  - **Admin Action Controls**: Allow appeal forgiveness (`is_forgiven = true`, resolution reason and resolving admin), manual driver suspension, and direct warnings.
- **Trip Lifecycle Stakeholder Notification Invariant**:
  - Every Trip transition (`PUBLISHED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `EXPIRED`) MUST emit the corresponding domain event to promptly notify the driver and all booked passengers.

### 5.9 Push Notifications Architecture & Firebase Cloud Messaging (FCM) Integration
- **Mobile Device Push Token Flow**:
  - Use `expo-notifications` and `expo-device` to request OS notification permission and obtain the native FCM registration token (`Notifications.getDevicePushTokenAsync()`).
  - Configure Android notification channel `routeshare_default` with high importance, vibration, default sound, and badges.
  - Automatically call GraphQL `registerPushToken(token, deviceType)` after successful login (`usePushNotifications` at the root layout).
  - Call `unregisterPushToken(token)` on logout.
- **Account Switching & Shared Device Security Invariant**:
  - When user B logs in on a device previously used by user A, reassign `user_push_tokens.user_id = B.id` to prevent cross-account notification leakage.
- **Backend Multicast & Automatic Token Pruning**:
  - `FirebaseNotificationService` uses Firebase Admin SDK v13 (`firebase-admin/app`, `firebase-admin/messaging`) with multicast batches of up to 500 tokens.
  - Prune expired/uninstalled-device tokens on Firebase errors `messaging/registration-token-not-registered` or `messaging/invalid-registration-token`.
- **Trip notification delivery (confirmed 21/10/2026)**: The existing trip lifecycle BullMQ jobs call the shared notification service directly. The service idempotently persists an in-app notification before best-effort FCM push; it does not enqueue a second job. `core/events` remains available for other business milestones. The active reminder and no-passenger expiry paths notify the driver. No-show processing distinguishes CONFIRMED passengers from PENDING requests; inbox rows are persisted with the state transaction and push follows commit. No refund is claimed.

---

## 6. THREE SEPARATE STATE MACHINES

1. **Trip Lifecycle**:
   $$\\text{DRAFT} \\longrightarrow \\text{PUBLISHED} \\longrightarrow \\text{IN\\_PROGRESS} \\longrightarrow \\text{COMPLETED}$$
   $$\\text{PUBLISHED} \\longrightarrow \\text{EXPIRED} \\quad (\\text{15 minutes past departure without passengers})$$
   $$\\text{PUBLISHED} \\longrightarrow \\text{CANCELLED} \\quad (\\text{driver cancellation or Driver No-Show})$$
2. **Booking Lifecycle**:
   $$\\text{PENDING} \\longrightarrow \\text{CONFIRMED} \\longrightarrow \\text{COMPLETED}$$
   $$\\text{PENDING} \\longrightarrow \\text{REJECTED} \\mid \\text{EXPIRED}$$
   $$\\text{CONFIRMED} \\longrightarrow \\text{CANCELLED}$$
3. **Payment Lifecycle**:
   $$\\text{PENDING} \\longrightarrow \\text{PAID} \\longrightarrow \\text{PARTIALLY\\_REFUNDED} \\mid \\text{REFUNDED}$$
   $$\\text{PENDING} \\longrightarrow \\text{FAILED} \\mid \\text{CANCELLED}$$

---

## 7. HIGH-VELOCITY PAIR-PROGRAMMING RULES

1. **Superpowers workflow**. Follow the [working agreement](./AGENTS.md#working-agreement). New features and business rule, database, API or architecture changes require user approval of the spec and then the plan before coding. Execute inline and verify results. Diagnose complex bugs before fixing them. Minor UI, wording and simple fixes may proceed directly.
2. **Lean Testing**: Only run heavy test suites for major workflow completions or core engine refactors; do not spam test suites against remote RDS for simple tweaks.
3. **Zero-Trust Security**: No unwhitelisted inputs (`ValidationPipe`), zero credential leaks in logs or git, 100% Vietnamese UI and error messages.
4. **Peer & Self Code Review Discipline**: Apply rigorous review standards to every code assessment and implementation:
   - **Vulnerabilities**: Review booking/wallet race conditions, authorization bypasses (`@CurrentUser()`), failed transaction rollback, PII exposure, and state-machine violations.
   - **Bottlenecks**: Identify GraphQL/TypeORM N+1 queries (use DataLoader), missing GIST/B-tree indexes, excessive `FOR UPDATE` locking, blocked event loops, and mobile render cascades.
   - **Quality Assessment**: Check modular-monolith/domain-engine alignment (`CostSharingEngine`, `RouteMatchingEngine`), separation of concerns, technical debt, and Vietnamese user-facing errors.


## Implementation boundary: lifecycle/notification hardening (08/10/2026)
- Trip expiry and its unpenalized violation record are committed atomically. Inbox notifications and push intents share the state transaction; immediate enqueue follows commit, with durable outbox recovery and at-least-once provider submission.
- Driver no-show recording locks the driver profile and deduplicates by trip/type; strike three changes approval to REJECTED until admin review.
- Token registration is an atomic upsert. Unregistration requires authenticated ownership, protecting a shared device from stale logout requests.
- At departure + 15 minutes, lock/recheck the PUBLISHED trip and active bookings. Without CONFIRMED bookings, expire the trip and remaining PENDING requests without a penalty. With CONFIRMED bookings, cancel the trip with DRIVER_NO_SHOW, cancel active bookings with the Vietnamese reason "Tài xế không khởi hành đúng giờ", and record the existing driver penalty in the same transaction. Persist a notification for both parties for each changed booking plus a driver trip notice before commit; push is best effort after commit. Terminal-state retries are no-ops. A persistent one-minute BullMQ recovery job reconciles bounded batches of overdue PUBLISHED trips. Payment/refund processing remains separate.
- Passenger notifications do not claim completed refunds without a recorded refund result.

## Profile and KYC media security — 08/10/2026
- Store image blob keys for the correct storage, owner, and purpose; restrict KYC reads to the owner/ADMIN. Read SAS lifetime is 15 minutes; revoke older tokens separately on Azure.
- Admin web directory, trip oversight, dashboard counts, existing driver violation records, and booking/review/notification lookups use ADMIN-only read queries. These queries do not grant new write permissions, expose live GPS, or depend on online payment tables.

- Account lock (confirmed 27/12/2026): an admin locks a non-admin account with a reason. While the account still has unfinished trips or bookings it stays in "Chờ khoá": existing work finishes, but no new trips, bookings or passengers are accepted; the lock then applies automatically. A locked account can still sign in to read the reason, view its wallet, withdraw and contact support. See `docs/superpowers/specs/2026-12-27-account-lock-design.md`.
- Conduct decisions use separate 12-point passenger and driver ledgers. Only verified Admin decisions with a user-visible reason and matching trip/booking can deduct fixed rule points, capped at the remaining balance. One deduction per account, role and trip; reversal restores only that decision and preserves both records. At four points or fewer show a warning; zero blocks new bookings or publications respectively without cancelling existing trips or bookings. Legacy driver lifecycle records do not convert to points. Apply the additive migration before using the upgraded writers; verify authorization and native acceptance before release.
- Recurring writers apply the same zero-point limits to new work, not to existing bookings or successful request replays. An Admin deduction or reversal persists the recipient inbox notice and push intent with the decision; push is best effort and omits the reason. The reason remains in the authenticated history.
- Profile updates allow only name/avatar/bio/date of birth/gender. Names cannot be null/blank; birth dates must be valid and not in the future. Omitted values stay unchanged; null clears only nullable fields. Phone verification and Google synchronization use dedicated functions.
- Vehicle-specific luggage defaults: MOTORBIKE uses SMALL, cars use MEDIUM; MOTORBIKE accepts only SMALL/NO_LUGGAGE.
- Driver reset is dev/test-only, requires an explicit target, defaults to preview, and applies transactionally; reject accounts with trip/violation history.

## Home Publish navigation - 10/10/2026
- Home opens /(tabs)/publish when isDriverApproved is true, otherwise /driver-profile. Reuse cached/session Me state; BE still enforces publishing authorization.

## Shared Goong maps and location UX — 10/10/2026
- Android dev client and web use Goong for trip search and publishing, including route preview and map picker; no silent Mapbox/Google provider fallback in these flows.
- Publishing step 2 shares search's address editing/suggestions and confirmed map picking; publishing draft and search filters remain separate.
- Full-screen Goong preview/picker use draggable information panels at 14%/50%/90% (default 50%); camera padding follows settled panel height without remounting the map.
- GPS permission is requested only on the current-location button; denial permits manual picking. No background tracking.
- Client map tiles key is EXPO_PUBLIC_GOONG_MAPTILES_KEY, server Places/Direction key is GOONG_API_KEY; never expose the server key. Missing map configuration/network failures show Vietnamese messages and retry.
- Reuse computed publishing route; panel/price changes do not request routing. Changing an endpoint invalidates preview and stale responses. Existing fares, authorization, trip creation and DB schema remain unchanged.
- Android Goong picker: use a hardware-accelerated native Modal without competing entry animations; mount the shared bottom sheet at its initial snap point without animation. At 90% expansion hide the floating header and reduce top camera padding to keep the remaining map strip clear. Verify repeated picker opening/cancellation and step 4/back on the emulator.
## Feature branch rollout — 11/10/2026
- Implement planned features on feat/* branches, split commits by verifiable changes, and document dependencies/merge order. Keep unrelated dirty-workspace edits separate; prepare Goong stages for incremental merging into main rather than automatically merging them.

## System configuration phase 1 - 11/10/2026
- The implementation/handoff inventory for current and planned server-owned configuration is maintained in `docs/system-settings-catalog.md`; feature work must update it when introducing or consuming a setting.
- BE currently manages minimum/maximum rates, default search radius, minimum departure lead time, maximum rest-stop wait, and maximum waypoint distance. App/admin use fixed GraphQL fields; internal keys and defaults are centralized in BE.
- Missing configuration rows use defaults: 800 VND, 2,500 VND, 5km, 15 minutes, 30 minutes per rest, and 1km waypoint distance. A waypoint distance of 0 disables the corridor. Values from 100 to 5,000 meters apply to the original route. Rest-stop validation and routing through the selected stops still apply. Invalid values/database errors fail visibly without fallback. Minimum rate must not exceed maximum; the search ceiling remains 5km.
- New policy applies only to new creation/search requests, never existing prices/schedules. Omitted radius uses configuration; explicit radius still respects the 5km ceiling. Admin updates require authorization and a transaction. Minimum departure lead time is configurable from 1 to 1,440 minutes.
- Authenticated passenger search excludes the owner's trips and trips with a confirmed or unexpired pending booking for that viewer before candidate paging. An enrollment alone does not hide the template or its future departures; reminder-only passengers retain access to bookable occurrences and their own priority. General search requires forward displacement between the snapped endpoints and rejects pairs when both local edges point more than 120° away from the requested direction. Targeted booking/preview route lookup retains its existing contract. The typed ADMIN settings catalog defines defaults for search radius, pickup-time window and the best-match badge. These settings do not edit published trips or bookings.

## Along-route booking foundation - approved 20/10/2026
- Scope: persist fixed trip legs and partial booking segments; search passenger-selected points along saved route and calculate seat availability. The backend foundation has schema, trip-leg persistence, route search, and interval capacity. Booking creation/approval uses the booking commands flow; payment remains separate.
- Fixed driver legs and partial booking intervals are the approved representation. Passenger endpoints never add `trip_stops` to a published itinerary. Search ignores PENDING bookings for capacity and returns distinct passages on route loops.
- Detailed contract: `Backend/docs/superpowers/specs/2026-10-20-along-route-booking-foundation-design.md`.

## Rest stops and scheduling requirements - 11/10/2026 (design phase)
- Approved booking modes: automatic approval covers every booking meeting route, time, seat, and other eligibility conditions, including passenger-selected pickup/dropoff along the route. Drivers are responsible for stopping feasibility; do not add separate location approval or restrict automatic approval to driver-published stops. Manual mode lets drivers preview and approve/reject.
- Scheduled driver rests are optional visit/rest milestones, not mandatory pickup/dropoff stops and not a determinant of booking approval mode. Waiting must affect downstream pass-by times and trip completion ETA.

- Driver rests do not restrict all passenger pickup/dropoff locations. Product intent permits safely stoppable locations along the route, without assuming every polyline coordinate is legal. The along-route foundation is implemented in backend search; passenger booking commands and frontend integration are pending.
- The system calculates arrival at each rest stop; drivers choose departure time, not wait duration. Departure must be no earlier than arrival and no later than arrival plus the configured wait limit, default 30 minutes per stop. This is distinct from the schedule-conflict buffer.
- Approved phase A: maximum 5 rests; maxStopWaitMinutes is an integer from 1 to 1440, default 30. Preserve selected departures while valid; route/ETA changes that invalidate them block publication and require reselection instead of silently shifting appointments. Admin changes do not rewrite published trips. Phase B route-position/search/capacity backend foundation is implemented; booking commands and frontend integration are pending.
- Agreed clarification: the system checks route/direction compatibility and calculates time, seats, and cost; it does not certify stopping legality. Drivers must confirm safe/legal pickup/dropoff and arrange alternatives when necessary. Departure limits apply to scheduled driver rests, not automatically to every pickup/dropoff. trip_route_legs stores travel metadata for routing/scheduling; it does not replace booking_segments or reservation state.


## Passenger rest-schedule transparency - confirmed 12/10/2026
- Before booking confirmation and when viewing a booking, passengers must see every scheduled driver rest within their segment in order, including location/name, arrival, departure, and expected wait; pickup/dropoff alone is insufficient.
- Dropoff ETA includes all travel and preceding waits that affect arrival. Passenger onboard duration includes only waits between pickup and dropoff. Rests before pickup affect pickup time; rests after dropoff do not affect passenger arrival.
- FE uses the saved BE schedule without omitting or double-counting rests. Example: A 08:00, A-B travel 30 minutes, B rest 15 minutes, B-C travel 45 minutes: arrive B 08:30, leave B 08:45, arrive C 09:30.
- ETA is an estimate including rests, not an absolute real-arrival guarantee. Real-time ETA updates and post-booking schedule edits are outside this scope.
- Implementation status at this point: phase A has the scheduling engine and saved arrivals/departures; booking and passenger-segment rest display are not yet implemented. Test these scenarios before claiming completion.


## Test-process ownership - 12/10/2026
- The user runs FE/BE. Stop servers/build watchers started by the agent when no longer used or after testing; verify process ownership and never stop user-started processes.


## Route-bound rest stops - requirements 12/10/2026
- Drivers confirm A-B before adding rests. Admin configures maximum distance from a rest stop to the nearest position on the confirmed route, default 1 km. This is distance to the route, not origin/destination distance or added driving distance.
- The picker must show the reference route and immediate valid-area/distance feedback to prevent blind picking and late rejection. FE assists selection; BE revalidates requests.
- Approved flow: a fixed original A-B baseline governs every rest; the actual route through rests determines ETA. Show the allowed area, block out-of-area confirmation, and explicitly select departure after adding a stop. Endpoint changes require reconfirmation and draft validation. Design/plan approved; fixes were transferred to original FE/BE folders on feat/route-bound-waypoints for testing/review, uncommitted/unpushed at this point.


## Scope and publication schedule lock - 12/10/2026
- This rest-stop phase covers driver trip creation only; passenger pickup at a rest stop is deferred to the booking flow.
- Add all rests and choose departures in the draft before publication. After successful creation, drivers cannot add rests or new itinerary content. This does not prohibit cancellation under existing rules.


## Rest suggestions - scope 12/10/2026
- Automatic rest-location suggestions are deferred; do not add AI or POI-search APIs in this phase.
- Focus on confirming the route before rests, visualizing the allowed region under admin limits (default 1 km), immediate validity feedback, and explicit departure selection. Drivers search addresses or pick manually.


## Review before commit - 12/10/2026
- Prepare and verify changes for user review; commit only after explicit authorization. Idea/design/plan approval does not authorize commit, push, or merge. Do not automatically amend, squash, or discard existing commits.
- Design docs/superpowers/specs/2026-10-12-route-bound-waypoints-design.md was approved. Prepare an inline implementation plan for review; implementation and plan commit had not yet occurred at this point.


## Five-step publishing UI - approved 12/10/2026
- FE flow: 1 vehicle/seats/luggage; 2 A/B and departure date/time; 3 preview/confirm the original route, then optionally add rests with locations/departures; 4 review the actual route through rests, full schedule, and enter pricing within configured bounds; 5 booking-approval mode, notes, summary, and publication. Step 4 does not publish.
- Show five-step progress on every step. Use consistent green A/red B in fields/maps, icon controls near the map top below the header, one primary CTA per step, and a back arrow. Picker information, muted live pin coordinates, and confirmation must be visible; explain out-of-area rejection and block confirmation.
- Commit/push only after user review and explicit authorization.

## Agent instruction maintenance
- Keep AGENTS.md and ROUTESHARE_MASTER_CONTEXT.md prose in English; keep agent instructions concise. Preserve exact Vietnamese UI strings and user-facing messages as quoted examples. Preserve durable security, architecture, workflow, and business constraints; keep detailed feature flows, examples, and implementation history in the master context or existing design documents.

## Passenger booking presentation
- Preserve the seat count chosen during search; booking review displays it without another seat selector. Changes return to search, and preview/creation still validate capacity server-side.
- Emphasize the passenger's matched pickup-to-dropoff segment, with snapped endpoints and all scheduled rests within that interval. Show arrival, departure, wait duration, and estimated pickup/dropoff times from the saved schedule; never add waits twice. Exclude a rest ending exactly at pickup or beginning exactly at dropoff.
- Show the full published planned route and the passenger segment together on one map: a thin grey context route behind the thicker green passenger segment. Omit driver origin/destination markers, letter labels, legends, and route-mode switching. Use plain colored location pins without glyphs or letters: green pickup, red dropoff, orange rests within the passenger segment and grey rests outside. Tapping a pin reveals its location and saved times. Initially fit the full saved driver route and all rests; an optional focus control may zoom to the passenger segment. Booking review is read-only: no point-editing block or picker; changes return to search. This supersedes a passenger-only route-access restriction. There is no live vehicle GPS in this release.
- Reuse saved geometry. Booking preview returns optional segmentPolyline cut by fixed leg IDs and fractions, preserving route-loop order; do not request Goong Directions for map mode switches. Missing segment geometry must not be replaced with a newly computed route.
- Booking preview exposes nullable `segmentDistanceMeters` as the sum of geodesic lengths of those same clipped route legs. It is for display only and does not change fare, matching, or booking writes.

## Driver capacity and upcoming-trip presentation

- Driver seat views split each fixed route leg at confirmed passenger pickup/dropoff fractions. Show reserved/free seats on each subinterval; alighting releases a seat before boarding at the same boundary. Planned rests do not change occupancy by themselves. Keep published trip stops unchanged and use no new Directions calls.
- Driver summaries show offered seats with access to segment detail, never a fixed remaining-seat count for the entire trip. The owner-only summary query returns interval occupancy and full pending/confirmed totals independently of paginated passenger lists. Only CONFIRMED bookings reserve capacity.
- Mobile driver detail prioritizes pending requests, confirmed passengers, seat intervals, itinerary, then costs/vehicle. Sections show summaries while collapsed and allow multiple sections open. Initially expand pending requests only when present; preserve manual expansion on refresh and never auto-open on a new request. Confirmed summaries distinguish booking count from passenger journeys, not simultaneous occupancy.
- Completed driver seat history groups consecutive passenger dropoffs within 100 m along the saved route on the same leg, measured from the first dropoff in the group. Keep pickup boundaries and retain the final dropoff as the displayed boundary. Show the lowest available seat count across the displayed interval using the original reservations. Keep original intervals when route geometry is missing, and preserve saved pins, fares, and all capacity checks.
- Home combines future PUBLISHED driver trips with the passenger's future eligible PENDING/CONFIRMED bookings, ordered by scheduled departure/pickup. Include later today, show at most two role-labelled cards, and link to all trips when more exist. Fetch nearest passenger bookings server-side across history rather than filtering the most recently created page. Refresh on Home focus/foreground, without driver-mode switching.


- Booking approval mode is selected when publishing. Do not expose a post-publication automatic-approval switch or mutation. Existing bookings are unchanged; a control for closing new requests is deferred.
- Pending-request counts use a red circular badge counting requests, not seats; confirmed passengers use blue accents and capacity retains green/red semantic colors. Passenger estimated party totals remain visible before review and after confirmation, labelled as estimates rather than driver net settlement.

- Driver trip maps include all CONFIRMED passenger pickup/dropoff points independently of paginated booking lists. The owner-only summary supplies names, seats, saved coordinates and planned times. Group coincident coordinates without displacement; use compact plain blue pickup and purple dropoff pins (indigo for mixed points), with passenger/time details on tap. Keep published route and rest markers; reuse saved geometry without Directions calls. Invalid coordinates show a visible notice rather than substituted locations. The compact driver summary separates departure time/date, two endpoint rows, status and an offered-seats/distance/duration footer.

- Successful passenger booking creation clears the search/review stack and opens booking detail above Home; booking detail also exposes a direct Home action. Booking review/detail display driver avatar and vehicle photo from existing signed trip media URLs, with compact fallbacks for missing/failed media. Refresh trip data when entering these screens to renew signed URLs; never expose private KYC documents. Phone push uses the same recipient-specific title/body persisted in the inbox, retaining the booking/trip routing IDs; system lock-screen privacy settings still apply.

### Concise notification content (confirmed 22/10/2026)
- Phone push and inbox share persisted Vietnamese titles/bodies. Titles describe the event and actor where useful; booking bodies identify the passenger pickup/dropoff segment, planned pickup date/time in Asia/Ho_Chi_Minh, and booked seat count. Never substitute driver departure time for passenger pickup time.
- Shorten place labels and omit administrative address tails, booking codes and estimated prices from routine alerts. Rejection, cancellation and expiry explain their cause; driver penalty notices state the actual restriction and expiry (or admin reapproval requirement). Tapping opens authorized detail. Existing delivered notifications are not rewritten.

### Active-trip flow decisions (confirmed 22/10/2026; design, not implemented)
These decisions supersede earlier published-only approval, pre-pickup cancellation, full-party boarding and static-ETA restrictions for the upcoming active-trip release.
- Owners may start PUBLISHED trips from departure minus 15 minutes inclusive until departure plus 15 minutes exclusive, even without confirmed passengers. Starting and no-show processing serialize on the trip lock. Repeated starts are idempotent; persist stakeholder notices before best-effort push. Confirmed passengers are notified; offline clients synchronize server state on reconnect.
- Stop accepting new bookings after starting. Existing PENDING requests may be approved before their original pickup deadline only with fresh, reliable route progress and capacity revalidation. Reliably passed pickup points terminate pending requests with an explicit reason, remove them from the pending list and retain history; stale GPS blocks approval without terminating requests. Late approval sends one combined confirmation/active-trip notice.
- Pickup appointment contract (confirmed 26/10/2026): search date/time is only a matching preference; the pickup time displayed in the accepted booking preview becomes the immutable booking appointment. Creation carries `acceptedPickupTime`, revalidates it against the saved route schedule under the trip lock (at most 1 ms projection/serialization rounding), and rejects stale previews before writes. Persist the accepted time in `planned_pickup_time` and use it for manual expiry, notifications, arrival/absence and lateness rules. A changed accepted appointment changes the idempotency payload/key. Live ETA stays separate and never rewrites this appointment; existing bookings are not automatically backfilled from search criteria or current GPS.
- Active progress/ETA hardening (26/10/2026): live route fractions use the same unscaled geometry projection and cumulative geometry length as PostGIS matching; physical metres remain for proximity thresholds. ETA consumes unresolved itinerary events and must not erase unfinished pickup/rest waits because GPS is slightly beyond a pin. No radius increase or Directions call is required.
- Preserve the agreed pickup appointment and display live arrival ETA separately. ETA includes remaining travel, scheduled rests and necessary waits for earlier appointments exactly once. Early drivers wait until the appointment unless passengers voluntarily board early. Foreground GPS only; stale/off-route data must not masquerade as a current ETA or prove that a pickup has been passed.
- Passengers may cancel before verified boarding, with an optional reason. A delay reaching 15 minutes beyond the appointment grants fault-free cancellation until boarding, including when ETA later improves. Appointment plus 15 minutes without boarding grants the same right despite missing GPS. Other cancellations are logged without automatic penalties in the initial release.
- Boarding requires a booking-specific passenger-visible code verified online by the driver; downloaded codes remain viewable offline, failed guesses are limited and there is no driver bypass. Cancellation and boarding serialize; the first successful server transition wins and retries do not duplicate effects.
- Charge a boarded booking by its fixed booked seat count even if fewer people board; do not collect actual headcounts. Wholly absent bookings incur no journey charge. This supersedes the requirement that the full party must be present and the actual-headcount interpretation of cost sharing; the driver and non-boarded bookings remain excluded from the sharing denominator.
- After verified arrival near pickup and at/after the appointment, the driver may report not meeting the passenger without an extra five-minute wait. Close the unboarded booking, release its reserved interval and notify both parties, retaining appointment/arrival times, GPS freshness/evidence and optional explanations. This is a report, not an automatic passenger-fault finding: no automatic fines/strikes/locks; admins adjudicate reported disputes, including driver lateness.
- No mid-trip destination changes or early-alighting repricing in this release. Dropoff confirmation requires prior boarding and proximity to the booked dropoff. Completion requires proximity to the driver destination and resolution of all confirmed bookings, with none still onboard. Finalize interval costs for boarded bookings using booked seats; notify final amounts without claiming payment.
- Home prioritizes an active-trip card for each role. Driver view follows GPS over saved geometry and foreground route progress, showing the next ordered pickup/dropoff/rest in a compact bottom sheet; expand for itinerary and requests. New requests use a count badge without auto-expanding the sheet. Group coincident service points, process alighting before boarding and confirm bookings individually. Driver sees an input for the passenger code, never the code itself.
- Driver active panel UI (confirmed 26/10/2026): open near one-third height, increasing as needed for readable text/actions; map remains above, expand for itinerary and request review. Use a compact white next-stop summary, separate appointment/live ETA, a 32px passenger avatar (initials fallback), phone and icon-only call target (44px). Keep original small itinerary symbols. Pending requests remain visible above journey actions with count and a small indicator, hidden at zero; arrivals never auto-expand the sheet. Contact/avatar fields are returned only to the owner driver for CONFIRMED, not-yet-alighted bookings; reuse signed avatar URLs across polls. Other map screens keep existing sheet defaults.
- Before boarding, passengers see their own position, fresh vehicle position, pickup appointment, ETA and code; after boarding, show their segment, progress, remaining rests and dropoff. Passenger GPS permission is optional for viewing authorized vehicle progress. Do not disclose other passengers' identities or stops.
- Initial navigation is map-following plus saved route and next milestone, without turn-by-turn instructions or automatic rerouting. Manual panning pauses following until the user recenters. Off-route warnings preserve true GPS and saved geometry, suspend unreliable ETA/passed-point conclusions and do not automatically terminate requests.
- When usable GPS is beyond an unresolved service stop by more than the proximity tolerance, the driver view keeps that stop pending, warns that it was passed, and hides forward route guidance, ETA, and distance. Keep the true vehicle location and the full route for context.
- Detailed design thresholds (GPS age/accuracy, route/proximity tolerance), location authorization/retention, code lifetime and final operational states must be reviewed in the written implementation design before coding. Do not represent those parameters or this release as already implemented.

- Confirmed live-location privacy: only the owner driver and their CONFIRMED, not-yet-alighted passengers may access vehicle GPS while IN_PROGRESS. Revoke on cancellation, reported absence, alighting or trip termination; PENDING passengers cannot access it. Proposed technical thresholds and implementation architecture are in `Backend/docs/superpowers/specs/2026-10-22-active-trip-operations-design.md` (workspace-relative); they remain subject to design review.

- Boarding code policy (confirmed 22/10/2026): four digits including leading zeroes, stored in a booking-specific Redis namespace separate from sign-in OTP; limit five failed guesses per five minutes. PostgreSQL boarding/state remains authoritative. Invalidate on cancellation, absence, boarding or trip termination; late pickup is allowed. After Redis loss, reissue only to the authenticated eligible passenger, without driver bypass. See the active-trip design for transaction and recovery details.

### Active-trip slice 1 implementation boundary (23/10/2026)
- Working-tree implementation adds additive migration 1792972800000, typed active settings, owner-only start, atomic start inbox notifications, strict Redis foreground position/progress, role-authorized active queries, conservative saved-route ETA, active-request approval and passed-pickup rejection, Home entry and map/sheet UI. No routing-provider calls are introduced.
- The original slice restricted start to development. The start-trip hotfix enables the authenticated production mutation with the existing owner check, trip lock, database-time window, idempotent transition and post-commit delivery. Native end-to-end verification is tracked separately from unit coverage.
- The authorized active-trip view includes the assigned vehicle's type for live map markers; the location access rules are unchanged.
- Actual app/cloud database has not been migrated. Local disposable PostgreSQL verified additive changes, legacy-row preservation, admin-value preservation, the PICKUP_PASSED constraint and non-lossy downgrade protection. Android/iOS two-device GPS/push acceptance remains unperformed.
- Runtime implemented settings and planned settings are tracked in Backend/docs/system-settings-catalog.md. The existing published-only upcoming list remains separate from owner-authorized myActiveTrips.

### Publishing eligibility feedback (confirmed 24/10/2026)

- Publishing suspension UX (updated 25/10/2026): show a blocking modal over the actual publishing page, with a dimmed/inaccessible background and a Vietnam deadline without seconds. "Đã hiểu" and Android back return to Home without requesting data. Backdrop taps cannot expose an editable form. Keep network failure/retry separate, coalesce in-flight checks, and enforce a 30-second cooldown on entry/foreground/retry; expiry and authoritative submission rejection revalidate immediately. Loading/failure never imply eligibility; retain backend enforcement and the draft.
- Keep the publishing draft mounted during eligibility checks. Show recognized Vietnamese business rejections on submission, mask unknown/internal errors, and preserve route/draft except when an invalid baseline specifically requires reconfirmation. Refresh eligibility after rejection. Backend guard and locked transaction checks remain authoritative and report suspension distinctly from missing approval.

### Flow 6 — optional role-specific reviews and history (clarified 18/11/2026)

- Compatibility correction (19/11/2026): verified BOARD/ALIGHT also qualifies legacy CONFIRMED bookings whose trip fare policy is not v2; legacy finalization must retain its original status/occupancy inputs. V2 bookings require COMPLETED. Driver still requires Trip COMPLETED. Booking-scoped invitations filter before the inbox limit. Mobile remembers displayed invitation IDs per recipient on device and retries server acknowledgment on later query/mount; storage failure or uninstall while acknowledgment failed cannot guarantee once-only prompting.

- Passenger review requires authoritative BOARD/ALIGHT and a COMPLETED booking for v2, or a legacy CONFIRMED booking pending historical fare finalization; the shared Trip may remain IN_PROGRESS. Driver review additionally requires Trip COMPLETED. Operational continuation and destination completion belong to Flow 5.
- Reviews never block completion or require payment. "Để sau" retains manual entry. Require explicit 1–5 stars and a trimmed reason at 1–2 stars. Driver batches skip unrated entries, target each booking holder once regardless of seats, and validate all entries atomically before writes. Identical retries replay; conflicting retries fail.
- Show role-specific ratings/counts, not an undefined composite Trust Score. Low ratings never automatically deduct conduct points or restrict bookings; ADMIN adjudication is separate. Sent history is owner-only. Runtime and native acceptance must be verified separately.
- Conduct decisions remain in the user's role-specific history across all months. Driver and passenger balances separately start at 12 at midnight on the first day of each Vietnam calendar month. Deductions count by decision creation time; reversing an older month's decision records the reversal without crediting the current month. A reset does not remove legacy driver sanctions. The backend owns seven shared topics and 16 existing codes, with role, fixed penalty and verification guidance. Admin reads `adminConductCatalog`; both Admin and Mobile read `topicLabel` on their respective authorized history queries. Payment includes separate passenger and driver codes. The conduct catalog is separate from support intake topics; a report is not a decision.
- After server-verified ALIGHT, offer the passenger an optional driver-review popup: explicit 1–5 stars, selectable quick feedback and optional free text, with "Để sau" and later access from booking detail. No preselected rating or automatically submitted feedback; payment is not a prerequisite.
- After trip completion, the driver reviews passengers individually in one list, with per-booking stars, optional quick feedback/free text and one batch submit action. Skip unrated entries rather than applying a shared rating.
- Each review targets the booking holder account once per booking, regardless of booked party size; show booked seats for context. Only bookings actually boarded qualify; canceled/absent bookings use the reporting workflow rather than journey reviews. This eligibility is determined from authoritative operation events, never GPS proximity or local UI state.
- Suggested feedback is static Vietnamese selectable copy, not automatic praise: examples include "Tài xế nhiệt tình", "Xe sạch sẽ", "Ngồi thoải mái", "Lái xe an toàn", and driver-to-passenger "Đúng giờ", "Lịch sự", "Giữ vệ sinh". Persist real reviews server-side with ownership/eligibility and duplicate protection, reusing the booking/reviewer uniqueness contract.

- Review reminders (confirmed 25/10/2026): if the passenger is offline at ALIGHT, show the optional invitation on a later app opening. Automatically prompt at most once per booking; after "Để sau", keep a manual booking-detail entry without repeatedly opening a popup. Use server-backed invitation/acknowledgment state so reinstall/account switching does not recreate duplicate invitations.


### Platform fee and driver-funded discount

The default platform fee is 10% per booking through the typed `platformFeePercent` setting (0–100%, up to two decimal places). Snapshot the rate when publishing. Let `B` be the assigned booking base, `f` the snapshotted platform fee percentage, and `d` the snapshotted booking discount percentage. Compute `platformFee = B * f / 100`, `grossFare = B + platformFee`, `discount = grossFare * d / 100`, `unroundedPayable = grossFare - discount`, and `driverNet = payable - platformFee`. For new bookings, snapshot whole-VND rounding. Compute the fee and discount at full precision first, round base, fee and discount separately with 0.5 VND rounded up, then add rounded base and fee and subtract the rounded discount capped at their sum. Use that exact total for collection and receipts. Set driver net to the rounded payable minus the full fee. Keep allocation, fee and discount precision. Existing bookings retain their saved settlement policy. A zero assigned base produces zero fee and zero payable. Finalized fares are immutable. Fare finalization and receipt confirmation are separate.


### Active journey runtime — development acceptance (2026-10-25)

Operational APIs and mobile controls now cover arrival, Redis-verified BOARD, reported absence without automatic fault, ALIGHT, scheduled rest operations and trip completion. The server orders unresolved service points and supplies allowed actions; PostgreSQL remains authoritative. Passenger tracking is revoked after ALIGHT. Saved route geometry supplies the remaining passenger segment without new Directions requests. Fares use boarded bookings' fixed seat counts and finalized partial intervals; completion does not assert payment.

Reviews/invitations are persistent: passengers may optionally review after ALIGHT, and drivers rate individual booking holders after completion. Explicit stars are required; comments are required at 1-2 stars and optional at 3-5 stars. Display acknowledgment and session suppression prevent repeat prompts while manual review remains available. Completed-trip history retains its passengers and finalized amount/fee/driver-share breakdown.

Migration `1793068800000-AddJourneyOperationsAndReviews` is required before dependent mobile rollout. Local server acceptance and focused checks passed; production start remains gated pending native two-emulator acceptance. Application/cloud databases were not migrated by the agent.

### Active map route progress (confirmed 26/10/2026)
- Driver active maps show the remaining saved route in bright blue and traveled geometry in grey. Passenger maps highlight only the remaining booked interval; the rest of the driver route is grey. Reuse ordered saved geometry and validated server progress, including loop visits, without Directions requests or extra polling. Preserve the last reliable visible progress during stale, ambiguous or off-route GPS.
- A blue directional arrow represents the driver vehicle for both roles, retaining the last reliable heading when stationary. Keep true GPS coordinates. Before verified BOARD, passenger own position remains a blue dot and pickup a green pin. After server BOARD, hide own dot and pickup, follow the vehicle, retain the red dropoff pin and show remaining rests/ETA. Driver destination uses a red pin. Never infer boarding from GPS proximity.
- Approach: extend the existing authorized active view with full-route context and server-clipped remaining geometry; keep shared map defaults unchanged. Client-only nearest-point clipping was rejected because route loops and unusable GPS can choose the wrong occurrence.
- Inline implementation plan: (1) add nullable fullRoutePolyline and clip remaining driver/passenger geometry from validated leg/fraction; test authorization and clipping bounds. (2) add active-only route colors and arrow markers on native/web, retain reliable geometry/heading and hide boarded pickup; test role/BOARD/stale transitions. (3) run focused unit tests, TypeScript/lint and inspect native rendering when accessible. Do not commit or restart user servers.

### Journey completion and direct collection (approved 28/10/2026; prepared, native acceptance pending)

- Approved design: [journey completion and fares](docs/superpowers/specs/2026-10-28-journey-completion-fare-settlement-design.md); approved implementation plan: [inline execution](docs/superpowers/plans/2026-10-28-journey-completion-fare-settlement.md). These contracts supersede earlier trip-completion-only pricing and payment-before-ALIGHT descriptions for policy-versioned trips.
- For normal policy-versioned dropoff, use the published pickup/dropoff stops or the confirmed along-route points, never search addresses. Show one driver confirmation for ALIGHT and cash received using the server quote. Recheck cash due under lock and persist ALIGHT, final fare, receipt, fees and inbox atomically. Wallet-paid and zero fares need no cash confirmation. Preserve separate collection for outstanding fares and early exits. Revoke GPS on ALIGHT. Refresh both parties after commit. A changed amount requires a fresh preview. Repeating the same confirmation must not duplicate receipts or fees. Trip completion remains independent.
- Only verified BOARD participants share costs from their boarding position forward; keep historical occupants after their booking becomes COMPLETED. Whole-trip completion preserves finalized amounts, retains operational destination/itinerary checks and requires confirmed receipt for each payable finalized fare under the dropoff-settlement policy. Wallet-paid, waived and zero fares require no manual confirmation. Historical and interrupted trips retain their receipt controls without repricing or restoring tracking. Missing acknowledgment does not establish passenger fault.
- Voluntary early dropoff is an explicit exception to charging only traveled portions: the whole fixed booked party may leave early while retaining its originally booked-route obligation. Passenger accepts the exact point, amount and remaining obligation; driver confirms actual exit. Changed quote/allocation inputs require fresh consent. Forced exit is not voluntary consent; offline/disputed cases are not silently completed.
- Both supported dropoff paths record the same `ALIGHT` event on driver confirmation. Standard dropoff means the booked stop regardless of clock time; voluntary early dropoff means leaving before the booked stop. Notification titles distinguish those paths without classifying punctuality.
- Finalize the early booking from actual historical sharing plus current already-boarded participants' relevant remaining booked intervals, excluding unboarded future pickups. Its remaining-interval base obligation offsets those same saved-route intervals even if unpaid; later boarded passengers split only uncovered cost and may owe zero. Preserve the original obligation and collection against its booking, with no refund/top-up merely because another person boards later. Physical occupancy ends at ALIGHT and is never fabricated by financial coverage.
- Base-cost coverage precedes driver-funded discounts and snapshotted platform fees. Do not charge covered base twice. Fully covered zero bookings show "Không cần thanh toán", create no fictitious receipt and add no duplicate platform fee; actual driver-confirmed ALIGHT remains required. Customer-facing monetary amounts and notices display the nearest VND. Retain missing values and the stored per-kilometer rate.
- Terminal vehicle breakdown exempts bookings still onboard from the entire fare; unboarded bookings owe no fare. Preserve already-alighted finalized bookings, including "Chưa thu", without refunds. Record interruption evidence/reason, notify both parties, revoke tracking and do not infer driver fault. Acknowledgment can still be recorded for prior alighted receivables after interruption.
- Short UI labels: "Đã thu", "Chưa thu", "Phí nền tảng", "Thu nhập". Optional unpaid reporting preserves the debt and does not automatically impose penalties. Full receipt acknowledgment only; partial payments, generic corrections/disputes and automated refunds are outside this slice.
- Migration `1793232000000-AddBookingFareReceiptsAndCoverage` must precede upgraded writers/mobile. New starts use fare policy version 2; existing already-active versionless journeys retain legacy finalization. Historical finalized records are never inferred as paid. GPS quote/interruption evidence uses the existing 30-day cleanup with dispute hold.
- Branch implementation includes additive schema, interval allocation, direct receipt, consent/coverage, interruption, authorized projections and mobile surfaces. Focused checks and disposable local PostGIS acceptance have run; final verification is tracked in the plan ledger. Application/cloud DB migration and native two-emulator acceptance have not been performed. No commit/push or user-server restart was authorized.
- Driver platform-fee remittance, provider integration (MoMo/VNPay are examples only), invoice/reminder/restriction workflows and wallets/escrow are deferred. Future remittance direction: weekly Monday-Sunday in Vietnam time, cutoff Monday 00:00, due by Wednesday end. No overdue publishing block or penalty was approved; this future cadence is not implemented here.
- Admin financial operations are read-only. Show persisted finalized fares, receipt confirmations and platform fees separately. Driver withdrawals, payout execution and provider integration are deferred.
- Admin verification queues use server pagination and count-only navigation badges. Load private documents on selection. Persist verification decisions and related state atomically, and reject stale decisions. Record effective system setting changes in the same transaction as the update.
- Approved direct transfer: an approved driver manages one self-declared receiving account (bank, account number, account holder and enabled toggle). After authoritative ALIGHT, a positive whole-VND finalized unpaid fare can be paid directly via a booking-specific VietQR. The first QR request by the booking passenger freezes the destination and reference; account edits or disabling apply only to future QR creation. The backend never rounds legacy fares for QR generation, never infers payment from QR use, and records the method only on owner-driver receipt confirmation. Bank mismatches go through existing booking support. A payable outstanding fare continues to block normal dropoff-settlement trip completion until actual receipt is confirmed. No bank credentials, wallet, escrow or automatic reconciliation.

- Rating display: expose reviewCountAsDriver and reviewCountAsPassenger from persisted reviews by reviewee/role (valid 1-5 ratings), batched per GraphQL request without persisted counters or a migration. Show scores only with a positive review count; zero shows "Chưa có đánh giá" and a missing count shows "Chưa tải được đánh giá". Ride totals remain separate. Review submission invalidates related rating views; profile refreshes on focus/foreground without polling. Deploy the additive backend fields before dependent mobile queries.

- Low-rating validation and sent history: both review mutations reject 1-2 stars without a non-blank trimmed comment before database writes; do not rewrite historical reviews. "Đánh giá của tôi" lists only the authenticated reviewer's submitted reviews, newest first with bounded cursor pagination, optional booking filter, stars/tags/comment and journey context. It exposes no other person's private comments and offers no edit/delete action. Open it from Profile or an already-reviewed booking; clear displayed state across account changes, avoid polling and refresh after submission. Public received-review history and mutual-review visibility policies are outside this screen.
- Sent-review history uses the additive review_sent_timeline index migration (1793750400000) before rollout; it changes no reviews or ratings.

### Published-trip editing policy (planned implementation)

- Vehicle, offered seat count and the published per-km sharing rate cannot be edited after publication. Changing the sharing rate requires cancellation and a new publication, with notifications to affected passengers.
- A route change cancels the old trip and its active PENDING/CONFIRMED bookings and creates a linked replacement trip. Assign DRIVER_ROUTE_CHANGED automatically; allow an additional driver explanation. Passengers receive the cause and a link to review the replacement and submit a new request themselves.
- Schedule tolerance is the absolute difference from the original published departure time, for both earlier and later changes; intermediate edits never reset that baseline. A schedule change within the server-owned tolerance (default 30 minutes) retains the trip/bookings and notifies PENDING/CONFIRMED passengers of old and new times. Affected CONFIRMED passengers may cancel without automatic fault. A change beyond the tolerance requires explicit driver confirmation to cancel the old trip/bookings and create a replacement, using DRIVER_SCHEDULE_CHANGED.
- Ordinary driver cancellation uses DRIVER_CANCELLED plus the selected/written explanation. Persist actor, time, before/after values, applied policy threshold, affected bookings and old/replacement trip links for admin inspection; these records do not automatically establish a violation.
- This scope does not add cancellation for an onboard party. Retiming/replacement writers require the additive schema upgrade and local database/native acceptance before release.
- Recurring template edits affect only occurrences not yet generated. Already-published occurrences retain their saved data and bookings; changing one requires an explicit per-trip operation under the published-trip editing policy.

### Recurring publication and calendar visibility (development acceptance)

- Existing one-off or recurring trips take precedence over an unconfirmed candidate batch. Preview excludes conflicting dates and identifies the busy interval, including the 30-minute buffer; only an owner-driver trip reference may be disclosed. Intra-batch overlaps are checked before confirmation. A conflict arising after preview blocks all selected dates until the driver reviews and confirms again.
- Templates remain reusable across rolling seven-day batches. The driver may preview the next dates before the previous batch ends; existing/canceled occurrences are not recreated and every new batch requires explicit confirmation.
- Template creation/full edits/schedule edits use owner-scoped request IDs. Identical retries replay the persisted result before version checks; conflicting reuse fails. Persist immutable before/after template snapshots with the mutation transaction for admin oversight.
- Template mutation replay and immutable before/after history use `recurring_trip_template_changes`; apply additive migration `1794268800000-AddRecurringTemplateChanges` before upgraded writers. Mobile saves and schedule edits require `clientRequestId`. Owner-only `recurringTripTemplateDraft` supports corrections in the existing wizard; `adminRecurringTemplateChanges` exposes cursor-paginated evidence to admins. Earlier template revisions cannot be reconstructed from legacy current-only data.
- Revalidate saved templates against current price, wait and corridor policy without rejecting harmless snapshot differences. Preserve selected schedules and published trips. Retain server-owned original A-B baseline geometry for corridor revalidation; a legacy template lacking baseline evidence needs route reconfirmation if the corridor tightens. Reuse saved routing when ordered endpoint/rest coordinates do not change.


- Before publishing a recurring batch, the driver must review and explicitly confirm the actual trips/dates for one nearest eligible occurrence per chosen weekday in Asia/Ho_Chi_Minh, on selected weekdays. Display the actual start/end dates and conflicts before confirmation; enabling a template alone does not publish this batch. Seven calendar days do not imply seven trips.
- Show a per-date outcome identifying published trips or the reason a date could not be published. Recheck driver eligibility, vehicle eligibility and driver/vehicle schedule conflicts, including the existing 30-minute buffer, before each publication; never silently shift a departure.
- When a date conflicts, notify the driver with the affected date/time and an authorized conflict reference or busy interval; expose only trip details they are allowed to view. Retain the generation result/reason for admin inspection. Failed/skipped publication is distinct from cancellation or driver no-show.

- Canceling a dated recurring occurrence suppresses automatic regeneration for that template/date; other dates remain unchanged. This does not prohibit a separate explicit one-off publication.

- Every subsequent seven-day batch requires a fresh driver preview and confirmation. Do not automatically extend publication into unconfirmed dates; existing published trips and their bookings remain valid when the next batch is not confirmed.
- The driver may deselect individual dates in a seven-day preview without changing the recurring template weekdays. Omitted dates are not published and are recorded as driver-omitted for that batch, not as canceled trips; later batches still default to the template weekdays.

### Published schedule revision presentation (development acceptance)

- A permitted departure-time edit shifts the entire saved itinerary by the same delta: stop arrivals/departures and passenger pickup/dropoff appointments. Preserve travel metadata, geometry and rest durations; revalidate existing departure and schedule-conflict rules before committing the change.
- Passenger detail highlights the revised pickup appointment and shows a smaller earlier/later minute annotation relative to that booking's original accepted pickup appointment. This per-booking baseline is fixed at booking creation, including bookings created after an earlier trip edit; it is not search time, the previous revision or the trip's original departure. Per-change notifications still show the immediate before/after times. Retain original and prior schedule values for audit. Keep the appointment distinct from live GPS ETA; GPS never overwrites it.
- Notify affected PENDING/CONFIRMED passengers of the appointment change and preserve the agreed fault-free cancellation right. Appointment changes are persisted separately from search preferences and live GPS ETA; release acceptance remains required.

### Admin oversight of recurring and published-trip changes (development acceptance)

- Eligible driver edits/cancellations take effect under server policy without per-action admin pre-approval. Admin inspects the resulting evidence and handles reports afterward; an edit/cancellation or attention flag does not automatically establish a violation or impose a penalty.
- Retain actor, operation time, reason code/explanation, before/after schedule/route, the applied policy threshold, affected bookings, template/date/batch references and original/replacement trip links. Expose actionable change history and repeated-change/cancellation patterns to authorized admins.
- Show notification persistence/delivery outcomes accurately: inbox persistence and push-provider acceptance are not proof of phone delivery or reading. No arbitrary cancellation-frequency or near-departure penalty threshold is introduced by this policy.
- One driver confirmation submits the selected seven-day dates in a single API request and creates the concrete trips immediately, returning their results to the driver. Do not use per-date BullMQ generation jobs or defer publication to a nightly generator. Existing lifecycle/notification background processing remains separate.
- Confirming a seven-day batch is all-or-nothing: revalidate every selected date under schedule locks before publication. If any selected date conflicts or is invalid, create no trips and return the dated issues for correction/reconfirmation. A retry after timeout must return the original committed batch rather than publish duplicates.


### Recurring publication and trip-change runtime contract

- Published route/time edits close at or within `tripEditCutoffMinutes` (default 30) before either the current or proposed departure, even without bookings. Recheck with database time under the trip lock; successful idempotent replays remain valid. Closing editing never cancels a trip; cancellation retains its separate reason/confirmation and historical BOARD guard.
- The setting key is `trip.edit_cutoff_minutes`, a nonnegative integer with default 30. At exactly the cutoff editing is closed. Mobile uses a local deadline timer and foreground refresh without polling; API database time remains authoritative. Show the closed-edit explanation and retain an explicit cancellation path with the existing reason/confirmation. New departure time must also remain strictly outside the cutoff.

- `TripPublicationService` prepares validated routes outside transactions and writes stops, route/reservation legs and pricing inside the caller transaction. One-off and batch publication share deterministic schedule locks and the existing inclusive 30-minute conflict buffer.
- `trips.revision` protects published-trip edits; `original_departure_time` remains the cumulative tolerance baseline. `bookings.original_accepted_pickup_time` is initialized from that booking's accepted preview and never overwritten by revisions. Legacy backfill uses the persisted appointment; it cannot reconstruct unavailable older history.
- `trip_changes` records actor/idempotency key, revision, before/after schedules, original booking appointments/statuses, affected bookings, typed cause, applied tolerance, recurring references and replacement links. Notification IDs support accurate persisted/provider-accepted/failure inspection.
- `tripScheduleChangeToleranceMinutes` uses `trip.schedule_change_tolerance_minutes`, default 30, a nonnegative integer. Exactly the tolerance keeps bookings; greater changes or actual route/rest changes atomically cancel and replace. Vehicle, seats, rate and approval mode remain fixed. Unchanged route submissions reuse the saved itinerary and do not force replacement.
- Before shifting appointments, expire PENDING requests already due at their old authoritative deadline. Terminal booking times remain unchanged. Revision-aware reminder jobs ignore stale schedules; existing deadline checks and bounded lifecycle recovery cover missed enqueue.
- Driver cancellation requires a reason and no historical BOARD, even on an active trip. Both parties' inbox and push outbox commit with booking/trip state. Post-commit Redis cleanup is best effort; canceled state immediately revokes GPS/code access. Cancellation and editing do not automatically assign fault.
- Mobile supports recurring preview/publication, template weekday/time editing, impact confirmation, booking appointment deltas and replacement links. Replacement bookings require a fresh capacity/appointment preview and new request key. Admin oversight is read-only. SOS provides dialer assistance only; emergency contacts are user-entered and session-local. Onboard cancellation remains deferred.
- Runtime schema comes from Backend migrations `1793836800000-AddRecurringTripPublication` and `1793836801000-AddPublishedTripChanges`, not exported DBML. Applying migrations to an application/cloud database and successful two-device acceptance must be verified separately; implementation alone does not establish either.
- “Khách quen” shows up to five recent eligible passengers who have no saved preference with the current driver, ordered by their latest verified ALIGHT. Show avatar, name, verified shared ride count and latest shared date for suggestions and saved passengers. Show the effective discount once with a tag icon for saved passengers and reuse the discount form for direct addition or editing. Keep saved preferences, including disabled ones, in the saved list.

- Recurring template deletion archives the owner's template, stops future publication and reminders, and sends each affected passenger one notice. Preserve existing trips and bookings.

- Show schedule conflicts as soon as the driver selects a vehicle and departure with a known route ETA, or the passenger has a pickup/dropoff ETA. Revalidate at write time. Driver and vehicle trips use the existing inclusive 30-minute buffer. Passenger bookings check against confirmed pickup-to-dropoff intervals without that buffer. Unpublished recurring templates do not reserve time.

### Chat runtime contract

- Release booking chat first, then recurring enrollment chat using the shared chat infrastructure and screen.

- Use the RouteShare NestJS backend for chat. GraphQL handles sends, history and read state. PostgreSQL is authoritative. Deliver realtime updates over WebSocket after commit, catch up from persisted history after reconnect, and reuse the BullMQ/FCM push pipeline.
- Authenticate WebSocket connections with JWT. Enforce the same server-side participant and lifecycle authorization for GraphQL operations, WebSocket subscriptions and delivery, and push deep links. Enforce send and read cutoffs for existing sessions as well as new requests.
- Limit participant sends to 10 new messages per account in a rolling 30-second window by default, across devices and both conversation types. Successful idempotent replays do not consume another slot. On rate limiting, preserve the message content for an explicit retry.

- Booking and enrollment conversations open in a dedicated full-screen chat view.
- The chat header shows the other participant name and a context subtitle. Booking chat shows the trip date and saved pickup appointment in Vietnam time. Enrollment chat shows the Định kỳ context and currently approved weekdays.
- In the initial release, passengers open booking chat from booking detail or the active journey, drivers open it from the relevant booking row, and both open enrollment chat from enrollment details. Show “Nhắn tin” while sending is allowed and “Xem tin nhắn” during the read-only window. Authorized push links open the conversation directly.
- Both conversation types support plain text and preset replies in the initial release. Preset replies appear above the composer and populate an editable draft. The user explicitly sends the draft.
- Booking chat shows system milestones once per committed booking confirmation and trip start. Render confirmation with a check-circle icon and trip start with a vehicle icon. Broadcast affected booking chat updates after the trip-start transaction commits. Confirmation covers manual and automatic approval. Trip start appears for confirmed bookings still participating at start. Bookings approved after start show their confirmation and the current active trip state. Milestones do not increment unread message counts or send additional push notifications. Existing lifecycle notifications remain authoritative.
- For participant messages in booking and enrollment chat, use the generic push text 'Bạn có tin nhắn mới' when the recipient is outside the app. Tapping the notification opens the authorized conversation.
- Advance the account read position only through the latest message actually displayed in the open conversation. New messages below the visible area remain unread. Synchronize unread counts across devices for the same account.
- Show sending until server persistence is acknowledged. Preserve failed message content for explicit user retry using the original send identifier to avoid duplicates. Reject new sends after the conversation cutoff and surface the closed state.

- Each booking has its own private conversation between the trip owner driver and the booking holder, including multi-seat bookings, dated bookings from the same recurring enrollment, and rebookings. Booking chat opens when the booking becomes CONFIRMED, for both automatic and manual approval.
- Booking chat sending closes immediately on pre-boarding cancellation or recorded absence. Verified ALIGHT and trip termination due to breakdown while the passenger is onboard start a server-configured send grace period (default 120 minutes), measured from the persisted event time. Snapshot the send cutoff at the qualifying event. Setting changes apply to future qualifying events. After the cutoff, the conversation becomes read-only.
- Each recurring enrollment has a separate private conversation between the template owner driver and the enrollment holder. Sending opens on driver approval and closes when the enrollment stops. Individual dated booking changes follow their own lifecycle. Chat does not amend the enrollment; schedule changes follow the enrollment revision workflow.
- Participants may view booking and recurring enrollment chat history for 24 hours after sending closes. Participant access ends at that deadline.
- Delete each message when it reaches the server-configured retention period (default 30 days from sending), including in open booking and enrollment conversations. Record each message's expiry when it is accepted. Retention setting changes apply only to new messages. ADMIN may save only selected relevant participant messages still available from the reported conversation. Evidence copies expire 30 days after they are saved. The original messages retain their own expiry. Reports remain available after message deletion.
- Completed recurring trips appear individually in trip history with the Định kỳ tag. Báo cáo sự cố in trip history targets the dated booking. The same action in recurring enrollment details targets incidents specific to the enrollment conversation. Reporting remains available after participant chat access ends. Submitting a report preserves the conversation's existing send and read lifecycle.
- Users with the ADMIN role may view relevant messages from the reported conversation when handling the report. Access requires the ADMIN role and a valid report linked to the conversation.
- The Báo cáo sự cố form displays: “Quản trị viên có thể xem tin nhắn liên quan để xử lý báo cáo.”

- Chat message alerts use transient push delivery and never create notifications inbox rows. Persist push delivery intents separately from inbox records. Booking and trip lifecycle notices retain their existing inbox behavior.

- Chat push delivery is persisted per message/device in chat_push_deliveries and dispatched through the existing notification-push queue. Foreground devices suppress system chat banners/sound. A focused chat catches up via GraphQL on socket or push events; other screens show one generic in-app banner per message. Background/ordinary termination uses OS push presentation without waiting for presence TTL. Push receipt never marks messages read.

## Driver reminders for recurring publication

For active reminder-only templates, retain the driver reminder at 18:00 Friday Vietnam time. Add an independent driver reminder after a dated recurring trip reaches COMPLETED and the same template has no upcoming published trip. Evaluate after completion is persisted, deduplicate by completed trip, and link to recurring management. The Friday reminder does not suppress the completion reminder. The Sunday 18:00 Vietnam-time missing-date check remains in effect for affected drivers and approved passengers.

- Post-trip support callbacks use only the verified account phone of the reporter. Mask it in the form and restrict full access to admins handling the case. To change the callback number, update and verify the account phone.
- Post-trip support uses a DB-seeded, admin-managed topic and issue catalog. Keep payment and other primary topics visible at the top level. Other covers unmatched issues. Configure required answers per issue and allow immediate submission for safety issues. Each issue may offer one short prompt. Require an answer when essential to identify the problem, including lost items, payment discrepancies and Other. Clear issues such as a no-show may accept optional details. Seed the catalog before building admin CRUD.
- Post-trip support is booking-scoped for passengers and for driver issues involving a specific booking. The owner driver may report a trip-wide safety issue from the detail of a trip that ran. Apply the one-open-case rule per reporter, subject and issue. Selecting the same issue while its case is open opens that case. A different issue on the same subject may have a separate case. For trip-wide safety cases, authorized admins may inspect related bookings within their access scope.
- Let reporters reopen resolved post-trip support cases with a short reason, subject to the one-open-case rule. "Cần hỗ trợ thêm" reopens the same case and preserves prior results and handling history. If a matching case is already open, direct the reporter to it.
- Use a shared post-trip support queue with safety priority and one assigned admin per case. Queue older cases first within the same priority. Claim atomically through "Nhận xử lý" and display "Đang xử lý". Authorized admins may view cases within their scope; only the assigned admin records handling and publishes results. Preserve case and handling history on reassignment.
- Post-trip support shows three case states: "Đã tiếp nhận", "Đang xử lý" and "Đã có kết quả". Use them for queued new or reopened cases, assigned cases and cases with a published result, respectively. Keep internal verification details in the admin workflow.
- The assigned admin may reclassify a post-trip support case with a recorded reason while preserving the original reported issue. Update handling priority from the new classification. If a matching open case exists, link the cases for review and preserve both submissions. Submission deduplication continues to use the original issue.
- The Admin case detail uses the current handling issue and booking participants to show advisory matches from the backend conduct catalog. A report, reclassification, or support resolution does not deduct points. The assigned admin can explicitly record one linked deduction on an open booking-scoped case against the other participant; the server derives the target from the booking. Confirm the target, rule and user-visible reason. Trip-wide cases do not infer a responsible person and cannot directly deduct points. Unmatched issues carry no suggested rule. Show the linked decision and its reversal in Admin; do not expose the other participant's ledger or the private report in Mobile notifications/history.
- Incident report discovery starts with at most five owner-scoped eligible passenger bookings or driver trips, newest first by scheduled pickup or departure respectively. A driver trip qualifies through trip-wide eligibility or an eligible booking. Older incidents remain accessible through trip history and use the same submission eligibility checks.
- Post-trip support intake accepts a description and up to three optional private photos. Keep submitted photos with the case and restrict reads to the reporter and assigned admin. Admins may use authorized trip data, retained relevant conversation messages and handling notes during review.
- Post-trip support records admin handling and results. Contact takes place outside the case workflow. Case actions leave fare, receipt and account state intact. The assigned admin records the handling performed and publishes the result in-app. Use the authorized domain workflow for any separate financial or enforcement action and record its outcome in the case.
- Publishing a post-trip support result requires a reporter-visible response and allows an optional admin-only note. The response states the handling performed, the outcome and any next step. Record the publishing admin and timestamp, and notify the reporter in-app with access to the result.
- Allow post-trip reports for eligible trips and bookings in history without a separate submission deadline. Expired conversation messages do not block submission. Admin reviews authorized trip and booking data still available.
- Allow booking-scoped post-trip support for previously confirmed bookings with a scheduled pickup, including later cancellations and recorded absence. A verified ALIGHT makes the booking eligible for post-trip support even while the trip remains active. Offer issues compatible with persisted booking state and events. A passenger lost-item issue requires verified boarding. Requests that were never confirmed use existing support.
- Track both passenger and driver support cases under "Tài khoản" > "Yêu cầu hỗ trợ". Trip history and case notifications link to the relevant case there. Start reporting from the eligible trip or booking detail. Open the submitted or matching open case in account support. List the issue, related trip and status. Case detail shows the submission and published results and offers reopening when eligible. Return from case detail to the support list.
- SupportModule owns incident reports, support cases and the issue catalog. ChatModule owns conversations, message retention and the internal evidence reader.
- An admin may return an assigned support case to the shared queue when its assignee no longer has active ADMIN access. Require a reason and record the requeue event in the same transaction.

- In passenger trip history, the planned “Xuất hóa đơn” action exports a PDF on request once the selected booking has a recorded ALIGHT, a finalized fare and an owner-driver receipt confirmation. Eligibility is independent of whole-trip completion and the driver fee balance. Reuse the existing action.
- Use a fixed conversion of 1 VND per wallet unit.
- On withdrawal request, move the requested wallet units from available to pending withdrawal. Only available units can cover fees or another withdrawal. Eligible drivers initiate automatic bank withdrawals through payOS Payout. Complete the withdrawal on confirmed transfer success and release the hold on confirmed terminal failure. Retain the hold while the outcome is unresolved.
- Show the current available balance on the withdrawal form and in Admin reconciliation. Display the original transaction timestamp and the same stable RouteShare code on Mobile and Admin: `NV-` plus the top-up order number, `RV-` plus a persisted withdrawal reconciliation number, each padded to at least two digits. Admin “Giao dịch ví & Đối soát” accepts these codes and their historical aliases. Keep provider references and the wallet journal unchanged. Show a refund and its timestamp only when the journal records release of the corresponding hold; flag failed withdrawals missing that evidence for review. A released hold is not a completed bank withdrawal in finance reports.
- The minimum for a partial wallet withdrawal defaults to VND 10,000. A driver can withdraw the full positive available balance even below that minimum. The publication threshold does not reserve wallet funds; pending withdrawals remain unavailable. The normal payOS result still determines whether funds were sent.
- For legacy prepaid fees, an admin may move a bank-reconciled, unrefunded remaining balance to an existing new wallet when `DRIVER_FEE_ALLOW_LEGACY_TRANSFER` is enabled. Debit the old ledger and credit the new journal atomically, record the actor and unique reconciliation reference, and exclude unconfirmed deposits and promotional adjustments. This is an internal transfer; the driver requests the bank withdrawal separately.
- Drivers select a listed bank and verify the account number through Casso before saving. Show saved withdrawal destinations as compact masked rows. Open destination entry in a modal and look up a valid account when its field loses focus. Display the returned beneficiary name read-only and clear verification when bank or account number changes. Enforce one saved destination per driver, bank BIN and account number. Drivers may withdraw to any of their verified destinations regardless of beneficiary name. Admins do not approve destinations. Snapshot the verified destination on the withdrawal request.
- The planned minimum available wallet balance for new trip publication defaults to 50,000 VND and is configurable through system settings. Exclude pending withdrawals and apply the threshold at publication. Later balance or setting changes do not affect published trips. This setting is independent of the minimum withdrawal amount.
- With the wallet publication policy active, final publication requires available balance at least the greater of the configured minimum and the estimated platform fee. Estimate the fee from the server-prepared full-route sharing amount and publication fee rate, rounded to the nearest 100 VND; for a recurring batch, sum the per-trip estimates for the selected dates. Publication does not hold or debit funds. The actual fee is recorded on confirmed receipt, whether the passenger pays by cash or direct transfer.
- Use payOS collection to create a unique VietQR payment request for each wallet top-up. Offer a bank app picker through Casso Deeplink with payOS checkout as fallback. On provider-confirmed receipt, record the full deposit, settle outstanding platform fees first, and credit the remainder to available balance. Show the estimated allocation before payment and the recorded allocation in wallet history.
- Admin Finance has separate “Tổng quan”, “Giao dịch ví” and “Đối soát” views. Both wallet thresholds belong in system settings. Report accrued and collected platform fees by period and outstanding fees at period end. Show deposits and withdrawals separately. Filter transactions by date, type and status, and search by internal, payOS or booking reference. Open transaction details in a side panel that preserves list state. Reconciliation shows overdue or discrepant transactions and supports querying payOS for the latest status. payOS processes withdrawals automatically.

- Use Redis Streams for receipt rendering and analytics work, backed by a transactional PostgreSQL outbox and durable retry and reconciliation state. Acknowledge stream messages after durable processing or scheduling the next attempt. Reclaim abandoned deliveries and handle duplicates using business idempotency. Keep payout submission, payout reconciliation and receipt rendering commands separate from financial events consumed by analytics. Rebuild analytics from PostgreSQL when stream history is unavailable.

- Persist payout states QUEUED, PROCESSING, SUCCEEDED and FAILED. Create the withdrawal and balance hold atomically. The persisted withdrawal row is the durable payout work item. Reconcile ambiguous payOS responses with the same payout reference and idempotency key. Retain the hold until a definitive outcome. Apply a guarded terminal transition and its balance journal entry in the same transaction.

- BullMQ workers claim QUEUED and PROCESSING withdrawals and pending top-ups at next_check_at. Enqueue payouts after commit. A PostgreSQL sweep republishes due work when enqueue fails or a job is lost. Look up the original reference before retrying submission. Reuse the withdrawal ID as the payOS reference and idempotency key. After the automatic submission window, continue reconciliation and hold funds pending a definitive outcome.

- Recover missing VietQR top-up webhooks through PostgreSQL-backed payOS reconciliation and expose owner-only request status. Wallet credit and status reads operate independently of Redis. Read deposit totals and allocations from the PostgreSQL journal. Credit each request automatically at most once. Record additional transfers and amount mismatches for reconciliation. Webhooks and reconciliation use one receipt handler. Verify provider evidence, request reference, amount and receiving account. Deduplicate by provider and provider transaction ID. Apply the guarded request transition, journal and balance change in one PostgreSQL transaction.

- Build daily finance projections asynchronously from Redis Streams financial events, using Vietnam calendar days and transactional consumer deduplication. Publish stable event IDs through the PostgreSQL outbox. In one transaction, deduplicate by consumer and event ID and apply the projection. Acknowledge after commit. Report accrued fees by accrual date, collections by settlement date, and outstanding fees as of period end. Report wallet deposits and withdrawals separately. Show projection freshness and support rebuilding from PostgreSQL source records.

- Generate passenger receipt PDFs on demand through Redis Streams and reuse one private PDF per booking and document version. Enforce uniqueness on booking and document version. Show generation progress in the app and authorize booking ownership before issuing each short-lived download link.

- Use original RouteShare branding, icons and artwork in passenger receipt PDFs. Order the sections as a header with vehicle and people artwork, total paid, passenger review when available, fare breakdown, recorded payment method, and the booking pickup and dropoff itinerary.
- Passenger search, Assistant search and booking preview expose the estimated cost share, platform fee, driver-funded discount, nonzero rounding adjustment and total for the requested seats. Use the existing fare policy and do not estimate missing components in the client.
- Persist the estimated breakdown together with the booking total at creation and whenever confirmation recalculates the estimate. Return it on authorized booking detail reads. Leave the breakdown absent for existing bookings without a saved breakdown; do not reconstruct it from the rounded total.
- Explain the estimate using the matched on-route pricing distance, stored per-km rate when uniform across the segment, and the trip's snapshotted platform fee percentage.
- When search passes a matched passage to booking preview, revalidate those positions against the saved route, pickup deadline and current capacity. Do not silently substitute another passage; ask the passenger to search again if the match is no longer valid. Recalculate estimates with current confirmed occupancy.

- Generate a new receipt PDF version on the next export after a passenger submits a review following the initial export. Include the recorded review and reuse the finalized fare and receipt data. Deduplicate concurrent exports of the same booking and document version.

- Round the platform fee receivable for wallet collection once per booking to the nearest 100 VND, with 50 VND rounded up. Persist the original fee and the rounded receivable. Apply collections and outstanding balances against the persisted receivable. Preserve the finalized passenger fare and recorded receipt amount.

- Passenger wallet history must distinguish booked fare from the change in available balance. Show the amount used from the hold and the recorded release as part of settlement. Driver history separates net wallet credits, cash receipts, and platform fees collected or outstanding.

- Use backend-provided amounts for fare estimates, finalized payables, confirmed receipts and wallet fees. Format monetary values in the frontend without rounding. Display recorded legacy amounts in booking history, details and receipt PDFs.

- Accrue the platform fee at owner-driver receipt confirmation. Commit the receipt, fee receivable, available wallet debit, remaining fee debt and durable downstream work atomically. Admin tracks finalized bookings without receipt confirmation separately from fee debt.

- Apply the driver wallet platform fee policy only to trips first published from the wallet activation time. Snapshot eligibility on publication. Charge eligible bookings at driver receipt confirmation. Earlier trips remain exempt from wallet fee debits and wallet fee debt, regardless of receipt confirmation time. Evaluate each dated trip generated from a recurring template at publication. Passengers choose cash or direct bank transfer to the driver.

- RouteShare bears payOS payout service charges. Hold and transfer the full requested withdrawal amount. Track provider charges separately from driver wallet balances.


- WalletsModule owns new wallet balances, journal, deposits, withdrawals, bank destinations and payOS processing. DriverFeesModule owns booking fee receivables and calls WalletsModule in the caller transaction. BookingsModule owns receipt confirmation and receipt PDFs.

- Group wallet services and adjacent tests under services/accounts, services/topups, services/payouts and services/payos. Keep stream workers in queues and GraphQL and HTTP entry points at the module root.

- Planned passenger wallet payments are optional and available for individual bookings, including on trips published from a recurring template, when the request and planned pickup fall on the same Vietnam calendar day. Enrollment-generated and other-date bookings keep the existing payment methods. Always show cash as the default in booking review and hide unavailable payment methods. Show the estimated fare and obtain consent for a hold equal to the booking's maximum fare assuming it bears the full shared cost of its booked interval, using saved rates, applicable fees, discounts and rounding. In booking review, show the selected payment method and available balance. Place the estimated fare and the immediate hold amount on separate labeled rows immediately above the booking action. Explain briefly that the fare is settled at alighting and any unused hold is released. In booking details, show the booking status alongside the held amount while awaiting driver approval. Keep amounts and actions readable on narrow screens and at larger text sizes. Preserve the existing default payment method and require passengers to explicitly select the RouteShare wallet per eligible booking. Use a consistent wallet icon and the Vietnamese label “Ví RouteShare” in the payment selector, passenger and driver trip history and receipts, and Admin payment views. Pair the icon with its text label. Display the persisted payment method and settlement state so a released hold with cash fallback appears as cash on the booking, while the original wallet hold and release remain visible where transaction history is shown. Reserve the consented maximum fare in the same transaction that creates the booking request, for both manual and automatic approval. At request creation, revalidate wallet eligibility, available balance, and the quoted booking scope. For a valid quote, hold exactly the consented maximum. Changes in occupancy may change the estimate but do not change that maximum. A changed booked interval or seat count requires fresh quote consent. If the original passage is no longer eligible, require a new search. If an unchanged valid quote produces a different maximum, reject request creation without a hold and record the discrepancy. A manual pending request has a wallet hold, while seat reservation still starts only at confirmation. Approval reuses the existing hold. If funds are insufficient, create neither a request nor a hold, show the shortfall, and allow the passenger to top up or change payment method before retrying. Settle the finalized fare at verified alighting and release the unused amount. Before verified boarding, the passenger may explicitly switch from wallet payment to an eligible existing method. Record the new method and release the hold together, and show the updated method to the driver. Lock the payment method after verified boarding. Before verified boarding, when a driver schedule change takes effect and a retained wallet booking moves to a planned pickup date different from its request date in Vietnam time, release the full hold and automatically switch the booking to cash in the same transaction. Notify the passenger of the driver schedule change, the old and new pickup times, the amount released, and the resulting cash payment method. Bookings canceled by trip replacement follow the cancellation flow. If the finalized fare exceeds the consented hold, record verified alighting and the finalized fare, release the entire hold without debiting the passenger wallet, and switch the payment to unpaid cash as a system fallback after boarding. Notify both parties of the release and cash amount due. Record the discrepancy for investigation. The driver confirms receipt only after actual collection. On successful wallet settlement, debit the finalized payable from the passenger hold, credit the net proceeds to the driver wallet, credit the applicable platform fee to the platform wallet, and release the unused hold to the passenger available balance in the same settlement. Do not collect the same platform fee again from the driver wallet. Persist driver-confirmed alighting, finalized fare, wallet ledger entries, payment result, notification inbox entries, and push outbox entries in one PostgreSQL transaction. Permit one successful wallet settlement per booking and return the committed result on identical retries. Roll back the entire transaction on failure and dispatch push after commit. The owner driver confirms alighting to trigger wallet settlement without an additional passenger arrival confirmation. In the existing driver dropoff confirmation, show the server-provided estimated net amount to be credited to the driver wallet. Show the actual credited amount after successful settlement. After the wallet credit commits, notify the driver of the amount credited and resulting available balance using persisted transaction values. Use the shared wallet icon for wallet notifications in the inbox. Run the initial wallet payment acceptance with project-owner-controlled passenger and driver accounts and isolated test balances. Test withdrawal accounting with a test provider or test double and never submit a real bank payout during acceptance. Notify passenger and driver wallet owners about successful top-ups, successful withdrawals, failed withdrawals with a confirmed hold release, and their own completed trip wallet settlements. Persist one inbox notification per recipient and transaction outcome. Include the transaction amount, resulting available balance, and an authorized detail link in the inbox, and keep amounts and balances out of push previews. Show booking holds and releases in wallet history and booking detail. Fold release details into the existing booking notification for rejection, expiry, cancellation, or schedule change where applicable. Preserve existing passenger consent for voluntary early dropoff. Show the wallet settlement outcome on the receipt and use the existing post-trip incident reporting flow in trip history. Release any remaining hold in the transaction that ends a booking without a fare due under the existing policy, including rejection, expiration, cancellation of a pending request, eligible pre-boarding cancellation, recorded passenger absence, and trip cancellation before pickup. Record the released amount and reason in wallet history. Expire overdue pending bookings through the existing lifecycle recovery and release their holds in the same transaction. Recheck the booking state and pickup deadline under lock, deduplicate release on retries, and keep confirmed or active holds tied to their booking lifecycle. Passengers may request withdrawal of their available wallet balance at any time through the wallet withdrawal flow. Amounts held for bookings or pending withdrawals are excluded from available balance. PostgreSQL is authoritative for wallet balances, booking holds, and ledger entries. Use one RouteShare user wallet and one available balance per account across passenger and driver roles. Reuse the existing driver wallet and its approved driver profile requirement for opening a wallet. A passenger uses that same wallet when their account already has a wallet eligible for payment. Show the wallet option for every eligible booking with a qualifying passenger wallet and receiving driver wallet. The trip must support finalized fare settlement. Keep wallet onboarding and verification entry points in the wallet screen. If approval of the passenger wallet owner's driver profile is revoked, block new booking holds. Existing holds remain tied to the booking and can settle or release under the established booking rules. Top-ups and net trip earnings are available for eligible booking payments or withdrawals. Preserve ledger transaction types and use the shared available balance for the existing driver publication eligibility check. Credit platform fees to a separate platform wallet. Lock affected wallet rows in a consistent order and recheck available funds in the transaction before any hold or withdrawal. Concurrent requests use the balance committed by the preceding transaction and report insufficient funds without creating a hold or withdrawal. Released booking holds become available for payment or withdrawal.

- Admin Finance shows a posting-date overview in Vietnam time and a departure-date trip report with expandable, paginated booking details. Omit overview periods with no receipts or collected fees while retaining the end-of-period outstanding amount. Keep missing values distinct from known zero values. Show wallet cash movements and payout reconciliation separately.

- Admins manage conduct rules by creating, editing, deactivating and reactivating codes. Preserve historical decisions and correct points only by a reasoned reversal. Conversation reports use a single admin claim, private handling notes and a published result in the reporter's inbox. Keep enforcement separate.

- Filter vehicle classes and offered seats in SQL before the bounded search scan. Preserve ordered, radius- and time-qualified alternatives through interval capacity and priority checks. Schedule one pair per trip per round. Choose each trip's shortest fully measured combined Goong bike access, keeping geographic order for ties or unavailable routes.
- Rank trips by both-end proximity tier, absolute pickup-time deviation, then complete access distance before applying the admin result limit. Use geographic fallback after measured routes within the same tier and deviation. Mobile mirrors this order. Preserve confirmed endpoints, label straight-line fallback and estimate walking at 75 m/min; never deny booking based on estimated access time.
- Only the default search radius, pickup time window, best-match radius and trip result limit are editable matching settings. Keep technical limits in Backend/src/core/route-matching.config.ts, including the 5 km ceiling.
- Along-route search may sample neighboring projections on saved edges within the search radius. Share successful directed access routes briefly across search and preview, never availability, prices or booking decisions.
- A trip with intermediate rests uses published stops. Without rests, the driver chooses along-route pickup and dropoff (default) or endpoints only. Restore the last no-rest choice when the final draft rest is removed. Freeze policy on publication and keep approval mode independent.
- Apply the same policy to reusable templates and their generated trips. Published stops allow pickup at origin, both actions at intermediate rests and dropoff at destination. Endpoints only requires origin to destination. For along-route trips, passengers may adjust both suggested points on the saved route map after search. Never add stops or detours. Revalidate ordered positions, pickup deadline, interval capacity and schedule. Refresh ETAs and fare before confirmation. Both roles use the confirmed positions for navigation. Requested addresses remain separate.
- Preserve existing published policies, legacy along-route behavior and booked endpoints. Scheduled stop departure sets the pickup appointment and deadline. Scheduled arrival sets the dropoff estimate. Keep interval cost sharing unchanged.

- Each booking with verified boarding incurs the snapshotted pickup surcharge once, regardless of seats or shared pickup points. The server setting `booking_pickup_surcharge_vnd` defaults to 2,000 VND. Show it before confirmation and on the receipt, include it in wallet holds, and credit it in full to the driver. Admins configure the amount under pricing and fees. Driver booking views distinguish the estimated post-fee proceeds, finalized net after platform fees, and confirmed receipt status. Add it after the platform fee and trip discount. Do not charge bookings canceled before boarding or reported absent.

- Use “điểm dừng” consistently for planned intermediate stops in Vietnamese UI and server messages. Preserve user-entered place names.
- Route each ordered trip with intermediate stops in one Goong Directions request. Cache complete validated legs by exact ordered coordinates and vehicle for 24 hours, independently of scheduling.

- Pickup access warnings are advisory. A new passenger booking must honor the submitted whole-VND estimate or require a fresh preview. Preserve exact retries and legacy clients. Compare road-based access duration from the selected origin with time left until planned pickup. Never infer arrival from straight-line distance. Widen search only on explicit action. Validate optional acceptedEstimatedTotalVnd inside the trip lock before wallet or booking writes, after replay checks. Final settlement remains independent.

- Recover uncertain passenger bookings by authenticated owner and client request UUID only. Never resubmit automatically. The nullable myBookingIdByRequest query returns only an owned booking ID. Persist only UUIDs in protected per-account storage before native submission. A missing row is inconclusive. Offer manual recheck, explicit handoff or warned dismissal without cancelling the booking. Preserve pending IDs across restarts and account switches.

## Planned meeting choices and stop handling

- Group published-stop options by dated trip. Show one eligible pair per distinct suggested pickup with its interval seats, fare and door-to-door time. Expand up to N for a single trip and initially show one per group for multiple trips. Rank pairs within a trip by reachability, total access distance, overall duration and pickup time deviation. Allow editing both ends in results and booking review. Show N distinct suggestions per end including the current choice, with “Xem tất cả điểm hợp lệ” beyond N. Never silently replace a choice. Zero-wait intermediate stops require one verified driver action if empty. Otherwise process alighting before boarding and close after all obligations resolve without a separate departure tap. Positive waits retain arrival and departure. Admin controls meetingStopSuggestionLimit (integer 1–6, default 3) in system_settings under trip.search_meeting_stop_suggestion_limit. It limits initial suggestions per end only.

## Passenger search map

Focus one dated trip and ordered passage at a time. A row previews the map while Xem chặng opens booking for that pair. Keep the recommendation independent of focus. Show the saved driver route in grey, passenger segment in green and available access paths dashed. Reuse search paths and batch interval cuts by stored leg IDs and fractions. Load full geometry only for the focused trip, check its revision and retain markers when geometry is unavailable. No Directions fallback.

- Only the owner template list populates schedulePoints from saved stops by sequence. Never derive arrival from rounded duration.
