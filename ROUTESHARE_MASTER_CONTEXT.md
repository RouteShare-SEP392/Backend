# ================================================================================

Commit convention (confirmed 29/10/2026): use natural English Conventional Commit messages and separate verifiable features with their focused tests. Fare finalization, receipt collection, voluntary early dropoff and breakdown should not be bundled into a single feature commit.
# ROUTESHARE — MASTER ARCHITECTURE & DOMAIN SPECIFICATION (LIVING DOCUMENT)
# ================================================================================
# Primary Source of Truth for RouteShare Architecture, Business Logic, and Schema.
# Academic Capstone Project (2026 - 2027) | Vietnam Market | 4-5 SE Students.
# ================================================================================

## 1. PROJECT IDENTITY & CORE BUSINESS PRINCIPLES

### 1.1 Non-Negotiable Core Identity
- **NOT A RIDE-HAILING / TAXI CLONE**: RouteShare is NOT Grab, Uber, or Xanh SM. It is a cost-sharing carpooling platform for private vehicle owners traveling on planned trips with empty seats.
- **Stop-Based Overlap**: Matching is strictly based on overlapping route segments and stops (PostGIS LineString and Point buffer).
- **Proportional Segment Cost Allocation**: Passengers only pay their proportional share for the exact route segments they travel.
- **Driver Settlement & Platform Fee**: Platform fee is calculated on original base fare and deducted from the Driver's earnings. Wishlist discounts are borne by the driver.
- **Dynamic Actual Occupancy Sharing**: Cost sharing is calculated per trip leg using actual \`BOARD\` / \`ALIGHT\` events recorded during the ride. Final fare is locked after actual occupancy is known.

---

## 2. SYSTEM ARCHITECTURE & TECH STACK

### 2.1 Backend Architecture
- **KYC review**: Driver and vehicle verification submission, automatic approval, and admin approval/rejection use synchronous services. Verification status changes do not emit domain events; validation and related profile/vehicle updates belong to the review services.
- **Event ownership**: Business statuses live in the owning module's `enums/`; notification work types live in its `events/`. Booking uses `BookingStatus` and `BOOKING_EVENTS`.
- **Module layout**: Keep services and their unit tests in `src/modules/<module>/services/`. Resolvers and module definitions stay at the module root; domain engines stay in `engines/` and queue processors in `queues/`.
- **Modular Monolith + Event-Driven**: One NestJS codebase with API and worker entry points. Booking notification delivery may be asynchronous; RabbitMQ is not a mandatory project objective.
- **NO Microservices**: Do NOT split the backend into independent microservices.
- **Framework**: NestJS (TypeScript).
- **API Style**: GraphQL Code-First (Resolvers only translate requests, business logic lives in Services/Domain Engines).
- **Database**: TypeORM with Azure Database for PostgreSQL Flexible Server + PostGIS (Geometry & Spatial indexing).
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

## 4. DATABASE DESIGN (DBML; not an initialization script)

This diagram includes implemented structures and future product design (for example payments, settlements and recurring templates). It is not an executable PostgreSQL bootstrap or a replacement for migration history. Runtime columns, SQL types, composite constraints, partial indexes and triggers are defined by Backend migrations and entities.

For an existing/restored database, back up first, inspect the recorded TypeORM migrations, and apply only pending migrations from the Backend repository. Do not copy this diagram over existing tables, enable synchronization, or mark migrations as applied to bypass a mismatch. A database created manually from DBML must be reconciled before running upgrades; the current migration chain assumes its original base schema (including users), not a completely empty database.

See `Backend/docs/database-schema-and-upgrade.md` in the workspace (`docs/database-schema-and-upgrade.md` inside Backend) for commands and read-only verification. The latest migration covered here is `1793155200000-AddNotificationPushOutbox`; it follows active-trip/journey migrations.

Active notifications use transactional `notifications`, `notification_push_outbox`, `notification_push_devices` and audit-only `notification_push_replays`, with BullMQ/Redis dispatch. `notification_outbox` is retired; older RabbitMQ audit tables may remain only when preserved by the retirement migration. They are not active queues and must not be recreated from an old diagram.

```dbml
// =====================================================
// 1. ENUMS
// =====================================================

enum user_role {
  ADMIN
  USER
}

enum user_status {
  ACTIVE
  SUSPENDED
  DEACTIVATED
}

enum gender {
  MALE
  FEMALE
  OTHER
}

enum chattiness_level {
  QUIET
  TALKATIVE
  VERY_CHATTY
}

enum luggage_capacity {
  NO_LUGGAGE
  SMALL
  MEDIUM
  LARGE
}

enum vehicle_type {
  CAR_4_SEATS
  CAR_7_SEATS
  MOTORBIKE
}

enum verification_status {
  NOT_SUBMITTED
  PENDING
  APPROVED
  REJECTED
}

enum driver_verification_type {
  IDENTITY_CARD
  DRIVER_LICENSE
}

enum license_class {
  A1
  A2
  A
  B1
  B2
  B
  C
  D
  E
}

enum vehicle_verification_type {
  VEHICLE_REGISTRATION
}

enum trip_status {
  DRAFT
  PUBLISHED
  IN_PROGRESS
  COMPLETED
  CANCELLED
  EXPIRED
}

enum stop_type {
  ORIGIN
  INTERMEDIATE_STOP
  DESTINATION
}

enum recurring_trip_status {
  ACTIVE
  PAUSED
  CANCELLED
  COMPLETED
}

enum booking_status {
  PENDING
  CONFIRMED
  REJECTED
  CANCELLED
  COMPLETED
  EXPIRED
}

enum booking_fare_status {
  ESTIMATED
  FINALIZED
}

enum discount_source {
  NONE
  WISHLIST
}

enum booking_stop_event_type {
  BOARD
  ALIGHT
}

enum payment_status {
  PENDING
  PAID
  PARTIALLY_REFUNDED
  REFUNDED
  FAILED
  CANCELLED
}

enum payment_method {
  MOMO
  VNPAY
  VIETQR
  CASH
}

enum payment_provider {
  MOMO
  VNPAY
  VIETQR
  NONE
}

enum payment_transaction_type {
  PAYMENT_REQUEST
  PAYMENT_CALLBACK
  REFUND_REQUEST
  REFUND_CALLBACK
  CANCEL_REQUEST
  CANCEL_CALLBACK
  OTHER
}

enum payment_transaction_status {
  PENDING
  SUCCESS
  FAILED
  CANCELLED
}

enum settlement_status {
  PENDING
  PROCESSING
  SETTLED
  FAILED
  CANCELLED
}

enum review_role {
  AS_DRIVER
  AS_PASSENGER
}

enum report_status {
  OPEN
  UNDER_REVIEW
  RESOLVED
  REJECTED
}

enum violation_type {
  NO_SHOW_WITH_PASSENGERS
  EXPIRED_WITHOUT_PASSENGERS
  LATE_CANCELLATION
  PASSENGER_REPORT
}

enum penalty_action {
  NONE
  WARNING_SENT
  SUSPENDED_24H
  SUSPENDED_72H
  REVOKED_DRIVER_LICENSE
}

// =====================================================
// 2. USER & PREFERENCES
// =====================================================

Table users {
  id uuid [pk]
  phone varchar [unique, not null]
  email varchar [unique]
  password_hash varchar [not null]
  full_name varchar [not null]
  avatar_url varchar
  bio text
  date_of_birth date
  gender gender
  role user_role [not null, default: 'USER']
  status user_status [not null, default: 'ACTIVE']
  rating_as_driver decimal(3,2) [default: 5.00]
  rating_as_passenger decimal(3,2) [default: 5.00]
  total_rides_as_driver int [default: 0]
  total_rides_as_passenger int [default: 0]
  is_phone_verified boolean [default: false]
  is_identity_verified boolean [default: false]
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}

Table user_preferences {
  id uuid [pk]
  user_id uuid [unique, not null]
  chattiness chattiness_level [default: 'TALKATIVE']
  music_preference text
  smoking_allowed boolean [default: false]
  pets_allowed boolean [default: false]
  updated_at timestamp [default: `now()`]
}

// =====================================================
// 3. DRIVER PROFILE & VERIFICATION
// =====================================================

Table driver_profiles {
  id uuid [pk]
  user_id uuid [unique, not null]
  no_show_strike_count int [not null, default: 0]
  suspended_until timestamp
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}

Table driver_verifications {
  id uuid [pk]
  driver_profile_id uuid [not null]
  type driver_verification_type [not null]
  license_class license_class // required if type == DRIVER_LICENSE (A1, A2, A, B1, B2, B, C, D, E)
  document_number varchar [not null]
  front_photo_url varchar [not null]
  back_photo_url varchar
  expiry_date date
  status verification_status [not null, default: 'PENDING']
  reject_reason text
  reviewed_by uuid
  reviewed_at timestamp
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]

  indexes {
    driver_profile_id
    type
    status
  }
}

// =====================================================
// 4. VEHICLES & VEHICLE VERIFICATION
// =====================================================

Table vehicles {
  id uuid [pk]
  owner_id uuid [not null]
  make varchar [not null]
  model varchar [not null]
  color varchar [not null]
  plate_number varchar [unique, not null]
  vehicle_type vehicle_type [not null, default: 'CAR_4_SEATS']
  seat_capacity int [not null]
  photo_url varchar
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]

  indexes {
    owner_id
  }
}

Table vehicle_verifications {
  id uuid [pk]
  vehicle_id uuid [not null]
  type vehicle_verification_type [not null, default: 'VEHICLE_REGISTRATION']
  document_number varchar [not null]
  front_photo_url varchar [not null]
  back_photo_url varchar
  expiry_date date
  status verification_status [not null, default: 'PENDING']
  reject_reason text
  reviewed_by uuid
  reviewed_at timestamp
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]

  indexes {
    vehicle_id
    type
    status
  }
}

// =====================================================
// 5. DRIVER -> PASSENGER WISHLIST DISCOUNT
// =====================================================

Table driver_passenger_preferences {
  id uuid [pk]
  driver_id uuid [not null]
  passenger_id uuid [not null]
  discount_percent decimal(5,2) [not null, default: 0.00]
  is_active boolean [not null, default: true]
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]

  indexes {
    (driver_id, passenger_id) [unique]
    driver_id
    passenger_id
  }
}

// =====================================================
// 6. WEEKLY RECURRING TRIPS TEMPLATES
// =====================================================

Table recurring_trip_series {
  id uuid [pk]
  driver_id uuid [not null]
  default_vehicle_id uuid
  default_cost_per_km decimal(10,2) [not null]
  total_seats_offered int [not null]
  available_seats int [not null] // Legacy compatibility; interval reservations are authoritative
  luggage_allowed luggage_capacity [not null, default: 'MEDIUM']
  is_instant_booking boolean [not null, default: false]
  departure_time time [not null]
  timezone varchar(50) [not null, default: 'Asia/Ho_Chi_Minh']
  start_date date [not null]
  end_date date
  status recurring_trip_status [not null, default: 'ACTIVE']
  driver_notes text
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]

  indexes {
    driver_id
    status
  }
}

Table recurring_trip_weekdays {
  recurring_series_id uuid [not null]
  weekday int [not null] // 1 = Monday ... 7 = Sunday

  indexes {
    (recurring_series_id, weekday) [pk]
  }
}

Table recurring_trip_stops {
  id uuid [pk]
  recurring_series_id uuid [not null]
  sequence_order int [not null]
  stop_name varchar [not null]
  stop_address text [not null]
  stop_type stop_type [not null]
  location "geometry(Point, 4326)" [not null]
  arrival_offset_minutes int [not null]
  departure_offset_minutes int [not null]

  indexes {
    (recurring_series_id, sequence_order) [unique]
  }
}

// =====================================================
// 7. CONCRETE TRIPS, STOPS & ROUTE
// =====================================================

Table trips {
  id uuid [pk]
  driver_id uuid [not null]
  vehicle_id uuid [not null]
  recurring_series_id uuid // NULL = one-off, NOT NULL = from recurring template
  departure_time timestamp [not null]
  estimated_arrival_time timestamp [not null]
  total_seats_offered int [not null]
  luggage_allowed luggage_capacity [not null, default: 'MEDIUM']
  is_instant_booking boolean [not null, default: false]
  route_polyline text
  route_geometry "geometry(LineString, 4326)"
  total_distance_km decimal(6,2) [not null]
  total_duration_minutes int [not null] // Includes rest time
  max_stop_wait_minutes_snapshot int // NULL for older trips; limit in effect at publication
  status trip_status [not null, default: 'PUBLISHED']
  driver_notes text
  cancellation_reason text
  cancelled_by uuid
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]

  indexes {
    driver_id
    vehicle_id
    recurring_series_id
    departure_time
    status
  }
}

Table trip_route_legs {
  id uuid [pk]
  trip_id uuid [not null]
  sequence_order int [not null]
  distance_meters int [not null]
  duration_seconds int [not null]
  geometry "geometry(LineString, 4326)" [not null]
  indexes { (trip_id, sequence_order) [unique] }
}

Table trip_stops {
  id uuid [pk]
  trip_id uuid [not null]
  sequence_order int [not null]
  stop_name varchar [not null]
  stop_address text [not null]
  stop_type stop_type [not null]
  latitude decimal(10,7) [not null]
  longitude decimal(10,7) [not null]
  location "geometry(Point, 4326)" [not null]
  planned_arrival_time timestamp [not null]
  planned_departure_time timestamp [not null]

  indexes {
    (trip_id, sequence_order) [unique]
  }
}

Table trip_legs {
  id uuid [pk]
  trip_id uuid [not null]
  route_leg_id uuid [unique, not null]
  from_stop_id uuid [not null]
  to_stop_id uuid [not null]
  sequence_order int [not null]
  distance_meters int [not null]
  cost_per_km decimal(10,2) [not null]
  segment_cost decimal(12,2) [not null]

  indexes {
    (trip_id, sequence_order) [unique]
    (trip_id, id) [unique]
  }
}

Table trip_pricing {
  id uuid [pk]
  trip_id uuid [unique, not null]
  base_cost_per_km decimal(10,2) [not null]
  total_estimated_fare decimal(12,2) [not null]
}

// =====================================================
// 8. BOOKINGS & DYNAMIC COST SHARING
// =====================================================

Table bookings {
  id uuid [pk]
  client_request_id uuid [not null]
  request_fingerprint varchar(64) [not null]
  transition_version int [not null, default: 1]
  booking_code varchar [unique, not null]
  trip_id uuid [not null]
  passenger_id uuid [not null]
  pickup_trip_leg_id uuid [not null]
  pickup_fraction decimal(12,9) [not null]
  pickup_location "geometry(Point, 4326)" [not null]
  pickup_label text [not null]
  planned_pickup_time timestamp [not null]
  dropoff_trip_leg_id uuid [not null]
  dropoff_fraction decimal(12,9) [not null]
  dropoff_location "geometry(Point, 4326)" [not null]
  dropoff_label text [not null]
  planned_dropoff_time timestamp [not null]
  seats_booked int [not null, default: 1]
  fare_status booking_fare_status [not null, default: 'ESTIMATED']
  estimated_total_amount decimal(12,2)
  base_amount decimal(12,2)
  discount_source discount_source [not null, default: 'NONE']
  discount_percent decimal(5,2) [not null, default: 0.00]
  discount_amount decimal(12,2) [not null, default: 0.00]
  platform_fee decimal(12,2)
  total_amount decimal(12,2)
  driver_earnings decimal(12,2)
  status booking_status [not null, default: 'PENDING']
  rejection_reason_code varchar(32) // NULL, DRIVER_DECLINED or SEATS_UNAVAILABLE
  driver_rejection_explanation varchar(200)
  cancellation_reason text
  cancelled_by uuid
  requested_at timestamp [default: `now()`]
  confirmed_at timestamp
  cancelled_at timestamp
  completed_at timestamp
  expires_at timestamp

  indexes {
    (passenger_id, client_request_id) [unique]
    trip_id
    passenger_id
    status
    fare_status
  }
}

Table booking_segments {
  id uuid [pk]
  booking_id uuid [not null]
  trip_id uuid [not null] // composite FK keeps booking and trip leg on the same trip
  trip_leg_id uuid [not null]
  start_fraction decimal(12,9) [not null]
  end_fraction decimal(12,9) [not null]
  seats_booked int [not null]
  segment_amount decimal(12,2) [not null, default: 0.00]
  finalized_at timestamp

  indexes {
    (booking_id, trip_leg_id) [unique]
    trip_leg_id
  }
}

Table booking_stop_events {
  id uuid [pk]
  booking_id uuid [not null]
  trip_leg_id uuid [not null]
  route_fraction decimal(12,9) [not null]
  location "geometry(Point, 4326)" [not null]
  event_type booking_stop_event_type [not null] // BOARD, ALIGHT
  occurred_at timestamp [not null, default: `now()`]
  created_at timestamp [not null, default: `now()`]
  created_by uuid [not null]
  notes text

  indexes {
    booking_id
    trip_leg_id
    event_type
    occurred_at
  }
}

// =====================================================
// 9. PAYMENT & SETTLEMENTS
// =====================================================

Table payments {
  id uuid [pk]
  booking_id uuid [unique, not null]
  payer_id uuid [not null]
  payee_id uuid [not null]
  amount decimal(12,2) [not null]
  platform_fee decimal(12,2) [not null, default: 0.00]
  net_amount decimal(12,2) [not null]
  method payment_method [not null, default: 'MOMO']
  provider payment_provider [not null, default: 'MOMO']
  status payment_status [not null, default: 'PENDING']
  transaction_reference varchar
  paid_at timestamp
  failed_at timestamp
  refunded_at timestamp
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]

  indexes {
    payer_id
    payee_id
    status
    transaction_reference
  }
}

Table payment_transactions {
  id uuid [pk]
  payment_id uuid [not null]
  provider payment_provider [not null, default: 'MOMO']
  type payment_transaction_type [not null]
  status payment_transaction_status [not null]
  amount decimal(12,2) [not null]
  partner_code varchar
  order_id varchar
  request_id varchar
  transaction_id varchar
  result_code int
  response_message text
  signature_verified boolean [not null, default: false]
  idempotency_key varchar
  created_at timestamp [default: `now()`]
  completed_at timestamp

  indexes {
    payment_id
    provider
    type
    status
    order_id
    request_id
    transaction_id
    (provider, idempotency_key) [unique]
  }
}

Table settlements {
  id uuid [pk]
  payment_id uuid [not null]
  driver_id uuid [not null]
  gross_amount decimal(12,2) [not null]
  platform_fee decimal(12,2) [not null]
  net_amount decimal(12,2) [not null]
  status settlement_status [not null, default: 'PENDING']
  provider_transaction_id varchar
  settled_at timestamp
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]

  indexes {
    payment_id
    driver_id
    status
    provider_transaction_id
  }
}

// =====================================================
// 10. REVIEWS, CHAT, SAFETY & REPORTS
// =====================================================

Table reviews {
  id uuid [pk]
  trip_id uuid [not null]
  booking_id uuid [not null]
  reviewer_id uuid [not null]
  reviewee_id uuid [not null]
  role review_role [not null]
  rating int [not null]
  comment text
  feedback_codes jsonb [not null, default: '[]']
  driving_safety_score int
  created_at timestamp [default: `now()`]

  indexes {
    (booking_id, reviewer_id) [unique]
    (reviewer_id, created_at, id)
    reviewee_id
  }
}

Table trip_conversations {
  id uuid [pk]
  trip_id uuid [not null]
  participant_one_id uuid [not null]
  participant_two_id uuid [not null]
  created_at timestamp [default: `now()`]
}

Table trip_messages {
  id uuid [pk]
  conversation_id uuid [not null]
  sender_id uuid [not null]
  content text [not null]
  is_read boolean [not null, default: false]
  created_at timestamp [default: `now()`]

  indexes {
    conversation_id
    sender_id
    created_at
  }
}

Table emergency_contacts {
  id uuid [pk]
  user_id uuid [not null]
  name varchar [not null]
  phone varchar [not null]
  relationship varchar
  is_active boolean [not null, default: true]
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}

Table sos_events {
  id uuid [pk]
  trip_id uuid [not null]
  user_id uuid [not null]
  current_location "geometry(Point, 4326)" [not null]
  triggered_at timestamp [not null, default: `now()`]
  resolved_at timestamp
  notes text

  indexes {
    trip_id
    user_id
    triggered_at
  }
}

Table reports {
  id uuid [pk]
  reporter_id uuid [not null]
  reported_user_id uuid
  trip_id uuid
  booking_id uuid
  type varchar [not null]
  description text [not null]
  status report_status [not null, default: 'OPEN']
  resolved_by uuid
  resolved_at timestamp
  created_at timestamp [not null, default: `now()`]
  updated_at timestamp [not null, default: `now()`]

  indexes {
    reporter_id
    reported_user_id
    trip_id
    booking_id
    status
  }
}

Table driver_violations {
  id uuid [pk]
  driver_id uuid [not null]
  trip_id uuid [not null]
  violation_type violation_type [not null]
  penalty_action penalty_action [not null, default: 'NONE']
  affected_passengers_count int [not null, default: 0]
  penalty_until timestamp
  is_forgiven boolean [not null, default: false]
  forgiven_by uuid
  forgiven_reason text
  created_at timestamp [not null, default: `now()`]

  indexes {
    driver_id
    trip_id
    violation_type
    created_at
  }
}

Table system_settings {
  id uuid [pk]
  setting_key varchar [unique, not null]
  setting_value text [not null]
  description text
  updated_by uuid
  created_at timestamp [not null, default: `now()`]
  updated_at timestamp [not null, default: `now()`]
}

// =====================================================
// 11. RELATIONSHIPS & FOREIGN KEYS
// =====================================================

// Users & Verifications
Ref: user_preferences.user_id - users.id
Ref: driver_profiles.user_id - users.id
Ref: vehicles.owner_id > users.id
Ref: vehicle_verifications.vehicle_id > vehicles.id
Ref: driver_verifications.driver_profile_id > driver_profiles.id
Ref: driver_verifications.reviewed_by > users.id
Ref: vehicle_verifications.reviewed_by > users.id
Ref: driver_passenger_preferences.driver_id > users.id
Ref: driver_passenger_preferences.passenger_id > users.id

// Weekly recurring trip templates
Ref: recurring_trip_series.driver_id > users.id
Ref: recurring_trip_series.default_vehicle_id > vehicles.id
Ref: recurring_trip_weekdays.recurring_series_id > recurring_trip_series.id
Ref: recurring_trip_stops.recurring_series_id > recurring_trip_series.id

// Concrete trips
Ref: trips.driver_id > users.id
Ref: trips.vehicle_id > vehicles.id
Ref: trips.cancelled_by > users.id
Ref: trips.recurring_series_id > recurring_trip_series.id
Ref: trip_stops.trip_id > trips.id
Ref: trip_route_legs.trip_id > trips.id
Ref: trip_legs.trip_id > trips.id
Ref: trip_legs.route_leg_id - trip_route_legs.id
Ref: trip_legs.from_stop_id > trip_stops.id
Ref: trip_legs.to_stop_id > trip_stops.id
Ref: trip_pricing.trip_id - trips.id

// Bookings & Segments
Ref: bookings.trip_id > trips.id
Ref: bookings.passenger_id > users.id
Ref: bookings.pickup_trip_leg_id > trip_legs.id
Ref: bookings.dropoff_trip_leg_id > trip_legs.id
Ref: bookings.cancelled_by > users.id
Ref: booking_segments.booking_id > bookings.id
Ref: booking_segments.trip_id > trips.id
Ref: booking_segments.trip_leg_id > trip_legs.id
Ref: booking_stop_events.booking_id > bookings.id
Ref: booking_stop_events.trip_leg_id > trip_legs.id
Ref: booking_stop_events.created_by > users.id

// Payment & Settlement
Ref: payments.booking_id - bookings.id
Ref: payments.payer_id > users.id
Ref: payments.payee_id > users.id
Ref: payment_transactions.payment_id > payments.id
Ref: settlements.payment_id > payments.id
Ref: settlements.driver_id > users.id

// Reviews & Chat
Ref: reviews.trip_id > trips.id
Ref: reviews.booking_id > bookings.id
Ref: reviews.reviewer_id > users.id
Ref: reviews.reviewee_id > users.id
Ref: trip_conversations.trip_id > trips.id
Ref: trip_conversations.participant_one_id > users.id
Ref: trip_conversations.participant_two_id > users.id
Ref: trip_messages.conversation_id > trip_conversations.id
Ref: trip_messages.sender_id > users.id

// Emergency & Reports
Ref: emergency_contacts.user_id > users.id
Ref: sos_events.trip_id > trips.id
Ref: sos_events.user_id > users.id
Ref: reports.reporter_id > users.id
Ref: reports.reported_user_id > users.id
// Active durable inbox; exactly one of booking_id and trip_id is set (SQL CHECK).
// Other inbox ownership/subject relationships are logical; migrations define physical FKs.
Table notifications {
  id uuid [pk]
  event_id uuid [not null]
  recipient_id uuid [not null]
  notification_type text [not null]
  booking_id uuid
  trip_id uuid
  aggregate_version int [not null]
  title text [not null]
  body text [not null]
  created_at timestamptz [not null, default: `clock_timestamp()`]
  read_at timestamptz

  indexes {
    (event_id, recipient_id, notification_type) [unique]
    (recipient_id, created_at, id)
  }
}

// Push intents and provider outcomes are separate from notification read state.
Table notification_push_outbox {
  notification_id uuid [pk, ref: > notifications.id]
  state text [not null, default: 'PENDING']
  available_at timestamptz [not null]
  expires_at timestamptz [not null]
  dispatch_until timestamptz
  lease_until timestamptz
  fence uuid
  generation int [not null, default: 0]
  devices_snapshotted boolean [not null, default: false]
  last_error_code text
  created_at timestamptz [not null]
  updated_at timestamptz [not null]
}
Table notification_push_devices {
  notification_id uuid [not null, ref: > notification_push_outbox.notification_id]
  token_id uuid [not null, note: 'Historical identity; deliberately no token FK']
  token_fingerprint text [not null]
  state text [not null, default: 'PENDING']
  attempts int [not null, default: 0]
  last_error_code text
  updated_at timestamptz [not null]
  indexes { (notification_id, token_id) [pk] }
}
Table notification_push_replays {
  id uuid [pk]
  notification_id uuid [not null, ref: > notification_push_outbox.notification_id]
  actor_id uuid [not null, ref: > users.id]
  reason text [not null]
  generation int [not null]
  device_outcomes jsonb [not null]
  created_at timestamptz [not null]
}

Table user_push_tokens {
  id uuid [pk]
  user_id uuid [not null]
  token text [unique, not null]
  device_type varchar(50)
  created_at timestamp [not null, default: `now()`]
  updated_at timestamp [not null, default: `now()`]

  indexes {
    user_id
    token [unique]
  }
}

Ref: reports.trip_id > trips.id
Ref: reports.booking_id > bookings.id
Ref: reports.resolved_by > users.id
Ref: driver_violations.driver_id > users.id
Ref: driver_violations.trip_id > trips.id
Ref: driver_violations.forgiven_by > users.id
Ref: user_push_tokens.user_id > users.id
Ref: notifications.trip_id > trips.id
Ref: system_settings.updated_by > users.id
```

---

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
   - Require pickup before dropoff in route order and planned pickup time within the requested window. Interpolate travel time from the saved leg departure; saved driver-rest waits affect downstream times exactly once. Retain distinct time-qualified passage pairs internally. Return one match per trip: the first pair with enough interval seats in the existing total pickup/dropoff distance, pickup-time, and route-position ranking, including across candidate pages. Do not discard alternatives before capacity checks. Return its snapped route points and minimum seat availability over the traveled interval. Bound results in SQL; do not filter all trips in Node.js.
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
   - **Wishlist Discount** (if active in \`driver_passenger_preferences\`):
     $$\\text{discount\\_amount} = \\text{base\\_amount} \\times \\left(\\frac{\\text{discount\\_percent}}{100}\\right)$$
     $$\\text{total\\_amount} = \\text{base\\_amount} - \\text{discount\\_amount}$$
   - **Platform Fee** (calculated on original base fare):
     $$\\text{platform\\_fee} = \\text{base\\_amount} \\times \\text{platform\\_fee\\_percent}$$
   - **Driver Earnings** (driver bears the wishlist discount):
     $$\\text{driver\\_earnings} = \\text{total\\_amount} - \\text{platform\\_fee}$$
   - Booking \`fare_status\` transitions from \`ESTIMATED\` $\\to$ \`FINALIZED\`.

### 5.4 Payment & Settlement Flow
- **Post-Trip Settlement**: After the trip finishes and the final fare is calculated, passengers pay via **VietQR, MoMo, or Cash**.
- RouteShare does not implement an internal wallet or escrow. \`payments.status\` records external provider state (\`PENDING\`, \`PAID\`, \`REFUNDED\`).

### 5.5 Recurring publication

- Runtime publication uses `recurring_trip_templates`, `recurring_trip_batches`, `recurring_trip_occurrences` and immutable `recurring_trip_attempts`; the older recurring-series DBML is a design diagram, not an executable runtime schema.
- Drivers preview and explicitly confirm selected weekdays/dates from tomorrow through today + 7 in Asia/Ho_Chi_Minh. A single synchronous transaction writes the whole batch, using saved route metadata and shared driver/vehicle schedule locks. No per-date generator, nightly publication or automatic extension is used.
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

1. **Direct Inline Execution**: Execute edits directly in the chat session for instant feedback; do not spawn subagents for normal interactive tasks.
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
- Missing configuration rows use defaults: 800 VND, 2,500 VND, 5km, 15 minutes, 30 minutes per rest, and 1km waypoint distance. Invalid values/database errors fail visibly without fallback. Minimum rate must not exceed maximum; the search ceiling remains 5km.
- New policy applies only to new creation/search requests, never existing prices/schedules. Omitted radius uses configuration; explicit radius still respects the 5km ceiling. Admin updates require authorization and a transaction. Minimum departure lead time is configurable from 1 to 1,440 minutes.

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

## Driver capacity and upcoming-trip presentation

- Driver seat views split each fixed route leg at confirmed passenger pickup/dropoff fractions. Show reserved/free seats on each subinterval; alighting releases a seat before boarding at the same boundary. Planned rests do not change occupancy by themselves. Keep published trip stops unchanged and use no new Directions calls.
- Driver summaries show offered seats with access to segment detail, never a fixed remaining-seat count for the entire trip. The owner-only summary query returns interval occupancy and full pending/confirmed totals independently of paginated passenger lists. Only CONFIRMED bookings reserve capacity.
- Mobile driver detail prioritizes pending requests, confirmed passengers, seat intervals, itinerary, then costs/vehicle. Sections show summaries while collapsed and allow multiple sections open. Initially expand pending requests only when present; preserve manual expansion on refresh and never auto-open on a new request. Confirmed summaries distinguish booking count from passenger journeys, not simultaneous occupancy.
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
- Detailed design thresholds (GPS age/accuracy, route/proximity tolerance), location authorization/retention, code lifetime and final operational states must be reviewed in the written implementation design before coding. Do not represent those parameters or this release as already implemented.

- Confirmed live-location privacy: only the owner driver and their CONFIRMED, not-yet-alighted passengers may access vehicle GPS while IN_PROGRESS. Revoke on cancellation, reported absence, alighting or trip termination; PENDING passengers cannot access it. Proposed technical thresholds and implementation architecture are in `Backend/docs/superpowers/specs/2026-10-22-active-trip-operations-design.md` (workspace-relative); they remain subject to design review.

- Boarding code policy (confirmed 22/10/2026): four digits including leading zeroes, stored in a booking-specific Redis namespace separate from sign-in OTP; limit five failed guesses per five minutes. PostgreSQL boarding/state remains authoritative. Invalidate on cancellation, absence, boarding or trip termination; late pickup is allowed. After Redis loss, reissue only to the authenticated eligible passenger, without driver bypass. See the active-trip design for transaction and recovery details.

### Active-trip slice 1 implementation boundary (23/10/2026)
- Working-tree implementation adds additive migration 1792972800000, typed active settings, owner-only start, atomic start inbox notifications, strict Redis foreground position/progress, role-authorized active queries, conservative saved-route ETA, active-request approval and passed-pickup rejection, Home entry and map/sheet UI. No routing-provider calls are introduced.
- Start is restricted to development: the API refuses NODE_ENV=production and the mobile start action is development-only. Slices 2/3 (boarding codes, cancellation after pickup time, absence, dropoff, rest events and finalization) are NOT implemented. Do not use this partial flow for real trips.
- Actual app/cloud database has not been migrated. Local disposable PostgreSQL verified additive changes, legacy-row preservation, admin-value preservation, the PICKUP_PASSED constraint and non-lossy downgrade protection. Android/iOS two-device GPS/push acceptance remains unperformed.
- Runtime implemented settings and planned settings are tracked in Backend/docs/system-settings-catalog.md. The existing published-only upcoming list remains separate from owner-authorized myActiveTrips.

### Publishing eligibility feedback (confirmed 24/10/2026)

- Publishing suspension UX (updated 25/10/2026): show a blocking modal over the actual publishing page, with a dimmed/inaccessible background and a Vietnam deadline without seconds. "Đã hiểu" and Android back return to Home without requesting data. Backdrop taps cannot expose an editable form. Keep network failure/retry separate, coalesce in-flight checks, and enforce a 30-second cooldown on entry/foreground/retry; expiry and authoritative submission rejection revalidate immediately. Loading/failure never imply eligibility; retain backend enforcement and the draft.
- Keep the publishing draft mounted during eligibility checks. Show recognized Vietnamese business rejections on submission, mask unknown/internal errors, and preserve route/draft except when an invalid baseline specifically requires reconfirmation. Refresh eligibility after rejection. Backend guard and locked transaction checks remain authoritative and report suspension distinctly from missing approval.

### Journey review UX (confirmed 25/10/2026; design, not implemented)
- After server-verified ALIGHT, offer the passenger an optional driver-review popup: explicit 1–5 stars, selectable quick feedback and optional free text, with "Để sau" and later access from booking detail. No preselected rating or automatically submitted feedback; payment is not a prerequisite.
- After trip completion, the driver reviews passengers individually in one list, with per-booking stars, optional quick feedback/free text and one batch submit action. Skip unrated entries rather than applying a shared rating.
- Each review targets the booking holder account once per booking, regardless of booked party size; show booked seats for context. Only bookings actually boarded qualify; canceled/absent bookings use the reporting workflow rather than journey reviews. This eligibility is determined from authoritative operation events, never GPS proximity or local UI state.
- Suggested feedback is static Vietnamese selectable copy, not automatic praise: examples include "Tài xế nhiệt tình", "Xe sạch sẽ", "Ngồi thoải mái", "Lái xe an toàn", and driver-to-passenger "Đúng giờ", "Lịch sự", "Giữ vệ sinh". Persist real reviews server-side with ownership/eligibility and duplicate protection, reusing the booking/reviewer uniqueness contract.

- Review reminders (confirmed 25/10/2026): if the passenger is offline at ALIGHT, show the optional invitation on a later app opening. Automatically prompt at most once per booking; after "Để sau", keep a manual booking-detail entry without repeatedly opening a popup. Use server-backed invitation/acknowledgment state so reinstall/account switching does not recreate duplicate invitations.


### Confirmed platform fee — 2026-10-25

The default platform fee is 10% per booking, owned by the typed `platformFeePercent` system setting (0–100%, at most two decimal places). It follows the existing formula: `platform_fee = finalized base_amount × snapshotted percent / 100`; it is deducted from driver settlement, not added again to the passenger charge. Publishing snapshots the rate on the trip; later setting changes apply only to newly published trips. Existing trips without a previous fee policy receive the initial 10% snapshot in the additive migration. No payment or collection is implied by fare finalization.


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
- Driver "Trả khách" immediately records authoritative ALIGHT, finalizes that booking's fare and notifies both parties; the passenger sees "Cần trả" and the amount. Revoke vehicle tracking immediately. Payment is expected at dropoff but receipt is a separate record: owner driver "Đã thanh toán" changes "Chưa thu" to "Đã thu" and passenger state to "Đã thanh toán". No passenger demo-payment button or provider integration in this slice.
- Only verified BOARD participants share costs from their boarding position forward; keep historical occupants after their booking becomes COMPLETED. Whole-trip completion preserves finalized amounts, retains operational destination/itinerary checks and accepts uncollected fares. The owner driver can acknowledge actual receipt later in trip detail without repricing or restoring tracking. Missing acknowledgment does not establish passenger fault.
- Voluntary early dropoff is an explicit exception to charging only traveled portions: the whole fixed booked party may leave early while retaining its originally booked-route obligation. Passenger accepts the exact point, amount and remaining obligation; driver confirms actual exit. Changed quote/allocation inputs require fresh consent. Forced exit is not voluntary consent; offline/disputed cases are not silently completed.
- Finalize the early booking from actual historical sharing plus current already-boarded participants' relevant remaining booked intervals, excluding unboarded future pickups. Its remaining-interval base obligation offsets those same saved-route intervals even if unpaid; later boarded passengers split only uncovered cost and may owe zero. Preserve the original obligation and collection against its booking, with no refund/top-up merely because another person boards later. Physical occupancy ends at ALIGHT and is never fabricated by financial coverage.
- Base-cost coverage precedes driver-funded discounts and snapshotted platform fees. Do not charge covered base twice. Fully covered zero bookings show "Không cần thanh toán", create no fictitious receipt and add no duplicate platform fee; actual driver-confirmed ALIGHT remains required. Monetary display preserves the finalized amount rather than silently rounding it differently from the notice.
- Terminal vehicle breakdown exempts bookings still onboard from the entire fare; unboarded bookings owe no fare. Preserve already-alighted finalized bookings, including "Chưa thu", without refunds. Record interruption evidence/reason, notify both parties, revoke tracking and do not infer driver fault. Acknowledgment can still be recorded for prior alighted receivables after interruption.
- Short UI labels: "Đã thu", "Chưa thu", "Phí nền tảng", "Thu nhập". Optional unpaid reporting preserves the debt, does not block trip completion and does not automatically impose penalties. Full receipt acknowledgment only; partial payments, generic corrections/disputes and automated refunds are outside this slice.
- Migration `1793232000000-AddBookingFareReceiptsAndCoverage` must precede upgraded writers/mobile. New starts use fare policy version 2; existing already-active versionless journeys retain legacy finalization. Historical finalized records are never inferred as paid. GPS quote/interruption evidence uses the existing 30-day cleanup with dispute hold.
- Branch implementation includes additive schema, interval allocation, direct receipt, consent/coverage, interruption, authorized projections and mobile surfaces. Focused checks and disposable local PostGIS acceptance have run; final verification is tracked in the plan ledger. Application/cloud DB migration and native two-emulator acceptance have not been performed. No commit/push or user-server restart was authorized.
- Driver platform-fee remittance, provider integration (MoMo/VNPay are examples only), invoice/reminder/restriction workflows and wallets/escrow are deferred. Future remittance direction: weekly Monday-Sunday in Vietnam time, cutoff Monday 00:00, due by Wednesday end. No overdue publishing block or penalty was approved; this future cadence is not implemented here.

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

- Before publishing a recurring batch, the driver must review and explicitly confirm the actual trips/dates in tomorrow through today + 7, inclusive, in Asia/Ho_Chi_Minh, on selected weekdays. Display the actual start/end dates and conflicts before confirmation; enabling a template alone does not publish this batch. Seven calendar days do not imply seven trips.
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
- Mobile supports recurring preview/publication, template weekday/time editing, impact confirmation, booking appointment deltas and replacement links. Replacement bookings require a fresh capacity/appointment preview and new request key. Admin oversight is read-only; mock SOS/emergency contacts and deferred onboard cancellation remain outside this change.
- Runtime schema comes from Backend migrations `1793836800000-AddRecurringTripPublication` and `1793836801000-AddPublishedTripChanges`, not exported DBML. Applying migrations to an application/cloud database and successful two-device acceptance must be verified separately; implementation alone does not establish either.
