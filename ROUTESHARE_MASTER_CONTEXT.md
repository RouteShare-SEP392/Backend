# ================================================================================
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
- **Modular Monolith + Event-Driven**: Single deployable NestJS backend with internal domain event dispatching.
- **NO Microservices**: Do NOT split the backend into independent microservices.
- **Framework**: NestJS (TypeScript).
- **API Style**: GraphQL Code-First (Resolvers only translate requests, business logic lives in Services/Domain Engines).
- **Database**: TypeORM with Azure Database for PostgreSQL Flexible Server + PostGIS (Geometry & Spatial indexing).
- **File & Media Storage**: Azure Blob Storage with SAS URL upload for KYC documents, vehicle photos, and user avatars.
- **Caching & Queues**: Redis for Phone OTP storage (5-minute TTL), BullMQ / Cron job queue for recurring trips, and search caching.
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

## 4. COMPLETE DATABASE SCHEMA (DBML v2)

\`\`\`dbml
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
  created_at timestamp [default: \`now()\`]
  updated_at timestamp [default: \`now()\`]
}

Table user_preferences {
  id uuid [pk]
  user_id uuid [unique, not null]
  chattiness chattiness_level [default: 'TALKATIVE']
  music_preference text
  smoking_allowed boolean [default: false]
  pets_allowed boolean [default: false]
  updated_at timestamp [default: \`now()\`]
}

// =====================================================
// 3. DRIVER PROFILE & VERIFICATION
// =====================================================

Table driver_profiles {
  id uuid [pk]
  user_id uuid [unique, not null]
  no_show_strike_count int [not null, default: 0]
  suspended_until timestamp
  created_at timestamp [default: \`now()\`]
  updated_at timestamp [default: \`now()\`]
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
  created_at timestamp [default: \`now()\`]
  updated_at timestamp [default: \`now()\`]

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
  created_at timestamp [default: \`now()\`]
  updated_at timestamp [default: \`now()\`]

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
  created_at timestamp [default: \`now()\`]
  updated_at timestamp [default: \`now()\`]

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
  created_at timestamp [default: \`now()\`]
  updated_at timestamp [default: \`now()\`]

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
  luggage_allowed luggage_capacity [not null, default: 'MEDIUM']
  is_instant_booking boolean [not null, default: false]
  departure_time time [not null]
  timezone varchar(50) [not null, default: 'Asia/Ho_Chi_Minh']
  start_date date [not null]
  end_date date
  status recurring_trip_status [not null, default: 'ACTIVE']
  driver_notes text
  created_at timestamp [default: \`now()\`]
  updated_at timestamp [default: \`now()\`]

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
  route_geometry "geometry(LineString, 4326)"
  total_distance_km decimal(6,2) [not null]
  total_duration_minutes int [not null] // Bao gồm thời gian nghỉ
  max_stop_wait_minutes_snapshot int // NULL với chuyến cũ; giới hạn áp dụng lúc đăng
  status trip_status [not null, default: 'PUBLISHED']
  driver_notes text
  created_at timestamp [default: \`now()\`]
  updated_at timestamp [default: \`now()\`]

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
  from_stop_id uuid [not null]
  to_stop_id uuid [not null]
  sequence int [not null]
  distance_km decimal(6,2) [not null]
  cost_per_km decimal(10,2) [not null]
  segment_cost decimal(12,2) [not null]

  indexes {
    (trip_id, sequence) [unique]
  }
}

Table trip_pricing {
  id uuid [pk]
  trip_id uuid [unique, not null]
  driver_cost_per_km decimal(10,2) [not null]
  recommended_cost_per_km decimal(10,2) [not null]
  min_allowed_cost_per_km decimal(10,2) [not null]
  max_allowed_cost_per_km decimal(10,2) [not null]
  created_at timestamp [default: \`now()\`]
  updated_at timestamp [default: \`now()\`]
}

// =====================================================
// 8. BOOKINGS & DYNAMIC COST SHARING
// =====================================================

Table bookings {
  id uuid [pk]
  booking_code varchar [unique, not null]
  trip_id uuid [not null]
  passenger_id uuid [not null]
  pickup_stop_id uuid [not null]
  dropoff_stop_id uuid [not null]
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
  cancellation_reason text
  cancelled_by uuid
  requested_at timestamp [default: \`now()\`]
  confirmed_at timestamp
  cancelled_at timestamp
  completed_at timestamp
  expires_at timestamp

  indexes {
    trip_id
    passenger_id
    status
    fare_status
  }
}

Table booking_segments {
  id uuid [pk]
  booking_id uuid [not null]
  trip_leg_id uuid [not null]
  seats_booked int [not null]
  boarded_seats int [not null, default: 0]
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
  stop_id uuid [not null]
  event_type booking_stop_event_type [not null] // BOARD, ALIGHT
  seats int [not null]
  occurred_at timestamp [not null, default: \`now()\`]
  created_at timestamp [not null, default: \`now()\`]
  created_by uuid [not null]
  notes text

  indexes {
    booking_id
    stop_id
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
  created_at timestamp [default: \`now()\`]
  updated_at timestamp [default: \`now()\`]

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
  created_at timestamp [default: \`now()\`]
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
  created_at timestamp [default: \`now()\`]
  updated_at timestamp [default: \`now()\`]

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
  driving_safety_score int
  created_at timestamp [default: \`now()\`]

  indexes {
    (booking_id, reviewer_id) [unique]
    reviewer_id
    reviewee_id
  }
}

Table trip_conversations {
  id uuid [pk]
  trip_id uuid [not null]
  participant_one_id uuid [not null]
  participant_two_id uuid [not null]
  created_at timestamp [default: \`now()\`]
}

Table trip_messages {
  id uuid [pk]
  conversation_id uuid [not null]
  sender_id uuid [not null]
  content text [not null]
  is_read boolean [not null, default: false]
  created_at timestamp [default: \`now()\`]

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
  created_at timestamp [default: \`now()\`]
  updated_at timestamp [default: \`now()\`]
}

Table sos_events {
  id uuid [pk]
  trip_id uuid [not null]
  user_id uuid [not null]
  current_location "geometry(Point, 4326)" [not null]
  triggered_at timestamp [not null, default: \`now()\`]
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
  created_at timestamp [not null, default: \`now()\`]
  updated_at timestamp [not null, default: \`now()\`]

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
  created_at timestamp [not null, default: \`now()\`]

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
  created_at timestamp [not null, default: \`now()\`]
  updated_at timestamp [not null, default: \`now()\`]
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
Ref: trips.recurring_series_id > recurring_trip_series.id
Ref: trip_stops.trip_id > trips.id
Ref: trip_route_legs.trip_id > trips.id
Ref: trip_legs.trip_id > trips.id
Ref: trip_legs.from_stop_id > trip_stops.id
Ref: trip_legs.to_stop_id > trip_stops.id
Ref: trip_pricing.trip_id - trips.id

// Bookings & Segments
Ref: bookings.trip_id > trips.id
Ref: bookings.passenger_id > users.id
Ref: bookings.pickup_stop_id > trip_stops.id
Ref: bookings.dropoff_stop_id > trip_stops.id
Ref: bookings.cancelled_by > users.id
Ref: booking_segments.booking_id > bookings.id
Ref: booking_segments.trip_leg_id > trip_legs.id
Ref: booking_stop_events.booking_id > bookings.id
Ref: booking_stop_events.stop_id > trip_stops.id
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
Ref: system_settings.updated_by > users.id
\`\`\`

---

## 5. CORE BUSINESS LOGIC & ENGINES

### 5.1 Route Matching Engine (Spatial PostGIS) & Schedule Conflict Invariant
1. **Trip Route Creation & Waypoints Support**:
   - External Routing API generates polyline $\\to$ PostGIS \`geometry(LineString, 4326)\`.
   - Stops stored as \`geometry(Point, 4326)\` with \`sequence_order\`:
     - Origin: \`sequence_order = 0\`, \`stop_type = StopType.ORIGIN\`.
     - Waypoints: \`sequence_order = 1..N\`, \`stop_type = StopType.INTERMEDIATE_STOP\`.
     - Destination: \`sequence_order = N + 1\`, \`stop_type = StopType.DESTINATION\`.
   - **Tài xế tự do chọn điểm dừng & Tự chịu trách nhiệm dừng đỗ**: Tài xế có thể chọn trạm dừng trung gian trên bản đồ; tài xế chịu trách nhiệm pháp lý tuân thủ Luật Giao thông Đường bộ (tuyệt đối không đón/trả trên lòng đường cao tốc).
   - **Schedule Conflict Guard (Chống trùng lịch 30 phút)**: Chặn tạo chuyến nếu tài xế hoặc phương tiện đã có chuyến ở trạng thái \`PUBLISHED\` hoặc \`IN_PROGRESS\` giao thoa thời gian:
     \`[departure_time - 30 phút, estimated_arrival_time + 30 phút]\` (\`SCHEDULE_CONFLICT_BUFFER_MINUTES = 30\`).
2. **Passenger Search & Stop-Based Overlap (Native PostGIS Query)**:
   - **Bán kính tìm kiếm**: Mặc định 5km, áp dụng trần tối đa 5km (\`MAX_SEARCH_RADIUS_KM = 5\`).
   - **Khớp thời gian thực tế**: So sánh thời gian tìm kiếm với \`planned_arrival_time\` của chính trạm đón đó trong khung giờ \`[departure_time - timeWindowMinutes, departure_time + timeWindowMinutes]\`.
   - **Spatial PostGIS Matching**:
     \`\`\`sql
     WHERE ST_DWithin(ts_pickup.location::geography, ST_SetSRID(ST_Point(lng1, lat1), 4326)::geography, radius_meters)
       AND ST_DWithin(ts_dropoff.location::geography, ST_SetSRID(ST_Point(lng2, lat2), 4326)::geography, radius_meters)
       AND ts_pickup.sequence_order < ts_dropoff.sequence_order
       AND ts_pickup.planned_arrival_time BETWEEN window_start AND window_end
     \`\`\`

### 5.2 Dynamic Seat Reservation & Overselling Prevention Invariant
- \`trip_legs\` does not store static \`available_seats\`.
- To prevent overselling, booking operations run inside a database transaction with a **Pessimistic Lock** on the trip record:
  \`\`\`sql
  SELECT * FROM trips WHERE id = $tripId FOR UPDATE;
  \`\`\`
- Enforce seat capacity on every overlapping leg between pickup and dropoff:
  $$\\sum_{\\text{active bookings}} \\text{seats\\_booked} + \\text{requested\\_seats} \\le \\text{trips.total\\_seats\\_offered}$$
  *(Active booking statuses: \`PENDING\`, \`CONFIRMED\`)*.

### 5.3 Dynamic Cost Sharing & Operational Event Log
1. **Estimated Booking Fare**:
   - Initial booking shows \`estimated_total_amount\` based on current planned occupants.
2. **Operational Boarding Events**:
   - Driver taps "Xác nhận đón khách" $\\to$ records \`BOARD\` event in \`booking_stop_events\`.
   - Driver taps "Xác nhận trả khách" $\\to$ records \`ALIGHT\` event in \`booking_stop_events\`.
3. **Trip Finalization Formula**:
   - When trip finishes, calculate actual occupancy per leg:
     $$SegmentPrice = \\frac{LegDistance \\times CostPerKm}{1 + \\text{ActualBoardedPassengersOnLeg}}$$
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
- **Post-Trip Settlement**: After trip finishes and final fare is calculated, passenger pays via **VietQR, MoMo, or Tiền mặt (Cash)**.
- RouteShare does not implement an internal wallet or escrow. \`payments.status\` records external provider state (\`PENDING\`, \`PAID\`, \`REFUNDED\`).

### 5.5 Recurring Trips Engine
- \`recurring_trip_series\` acts as a template for recurring weekly schedules.
- A scheduled cron job (NestJS \`@Cron\` + BullMQ/Redis) runs nightly to generate concrete \`trips\` for a rolling 7-day window.

### 5.6 Phone Verification & Soft Gate Architecture (SpeedSMS.vn)
- **SpeedSMS.vn Gateway**: Tích hợp gửi tin nhắn SMS OTP thực tế qua cổng SpeedSMS (`sms_type: 2` - OTP đầu số cố định CSKH).
- **Redis Security & Rate Limiting**:
  - Mã OTP 6 chữ số được lưu trên Redis với thời hạn (TTL) 300 giây (5 phút).
  - Cooldown 60 giây giữa các lần bấm gửi lại mã xác thực (`phone_cooldown:<phone>`).
  - Giới hạn tối đa 5 lần gửi OTP SMS / ngày / số điện thoại (`phone_otp:<phone>`) để chống spam và bảo vệ ngân sách SMS.
  - Dev Fallback: Tự động ghi mã OTP ra terminal server console khi chạy local/dev nếu chưa nạp tiền hoặc thiếu token.
- **Cơ chế Soft Gate (Chặn mềm)**:
  - Người dùng đăng nhập/đăng ký bằng Email hoặc Google chưa xác thực số điện thoại (`isPhoneVerified = false`) vẫn được vào app lướt xem chuyến đi.
  - Hiển thị Banner nhắc nhở màu vàng cam trên Home tab kèm nút bấm "Xác thực ngay".
  - Chặn và điều hướng đến màn hình `app/verify-phone.tsx` khi người dùng bấm "Đặt chuyến" hoặc "Tạo chuyến xe".

### 5.7 Publish Trip & 100% Goong Maps Architecture
- **100% Goong Maps Subsystem**:
- **Goong chung cho Android dev client và web (10/10/2026)**:
  - **Hiển thị bản đồ**: `GoongInteractiveMap` dùng MapLibre + Goong trên Android và Goong JS trên web; picker và preview không âm thầm chuyển nhà cung cấp. Giữ instance khi đổi tuyến hoặc kéo panel; iOS giữ triển khai hiện có trong đợt này.
  - **Tính lộ trình**: BE gọi Goong Direction với `GOONG_API_KEY`; lỗi trả thông báo tiếng Việt để thử lại, không thay bằng Mapbox hoặc ước lượng đường thẳng. Cache `route:goong:v2` tách dữ liệu fallback cũ. FE chỉ dùng `EXPO_PUBLIC_GOONG_MAPTILES_KEY`, không nhận key BE.
  - **Chủ quyền biển đảo**: Tích hợp các điểm đánh dấu quần đảo Hoàng Sa, Trường Sa, vùng biển Việt Nam (`vietnam-territories.ts`).
  - **Backend Module Architecture (`src/modules/maps/`)**: Gom toàn bộ logic định vị và bản đồ vào `MapsModule` độc lập, bao gồm `GeocodingService` (Goong Autocomplete, Reverse Geocode, Territory matching, Redis cache 7 ngày), `RoutingService` (Goong Direction, Redis cache 24h), `GeocodingResolver` và `RoutingResolver`. Thư mục `src/core/` giữ nguyên tính chất 100% thuần Infrastructure không chứa Resolver.
- **PostGIS Concrete Trip Entities**:
  - `trips`: Lưu `route_geometry` (LineString SRID 4326), `route_polyline`, cự ly, thời gian, số ghế chia sẻ và trạng thái.
  - `trip_stops`: Lưu trạm đón/trả với `location` kiểu `geometry(Point, 4326)` được đánh chỉ mục không gian `GIST(location)`.
  - `trip_pricing`: Lưu đơn giá cơ sở `base_cost_per_km` và tổng chi phí chia sẻ ước tính.
- **Driver Soft-Gate & Business Invariants**:
  - Chỉ tài xế đã được phê duyệt KYC (`isDriverApproved === true`) mới được gọi mutation `createTrip` (bảo vệ bởi `RequireApprovedDriverGuard`).
  - Phương tiện phải thuộc sở hữu của tài xế và đã duyệt đăng ký xe (`verificationStatus === APPROVED`).
  - Số ghế trống chia sẻ tối đa: $\text{seatCapacity} - 1$ (bắt buộc trừ 1 chỗ ngồi cho tài xế).
  - Khởi hành tối thiểu sau thời điểm tạo 15 phút.
  - Giá chia sẻ tuân thủ mức trần phi thương mại: 800đ - 2.500đ / km / ghế.
- **Cross-Platform Mobile Wizard**:
  - Giao diện Wizard 4 bước trên `app/(tabs)/publish.tsx`: 1. Chọn xe & ghế $\rightarrow$ 2. Chọn lộ trình $\rightarrow$ 3. Xem giá san sẻ (Bản đồ tương tác `RouteMap`) $\rightarrow$ 4. Đặt giờ & Đăng.

### 5.8 Trip Lifecycle Automation & Driver No-Show Invariant
- **Hai Delayed Jobs BullMQ (Lên lịch khi tạo chuyến)**:
  - Job 1 (`departure_time - 15m`): Gửi Push Notification nhắc nhở tài xế chuẩn bị xuất phát.
  - Job 2 (`departure_time + 15m`): Quét kiểm tra trạng thái chuyến bên trong transaction với pessimistic lock (`SELECT ... FOR UPDATE`).
- **Xử lý No-Show & Hết hạn**:
  - Nếu `trip.status !== PUBLISHED`: Bỏ qua (job vô hiệu nếu chuyến đã bắt đầu hoặc hủy trước).
  - Nếu chuyến **KHÔNG có khách đặt**: Chuyển trạng thái sang `EXPIRED`, gửi thông báo cho tài xế xác nhận chuyến đã hết hạn. Lưu log `driver_violations` loại `EXPIRED_WITHOUT_PASSENGERS` (không phạt).
  - Nếu chuyến **CÓ khách đặt**: Kích hoạt quy trình Driver No-Show:
    - Chuyển `trips.status = CANCELLED` với lý do `cancellation_reason = 'DRIVER_NO_SHOW'`.
    - Toàn bộ booking chuyển sang `CANCELLED` với lý do `Tài xế không khởi hành đúng giờ`.
    - Gửi thông báo khẩn cấp cho hành khách kèm link gợi ý các chuyến đi tương đồng cùng tuyến đường.
    - Lưu bản ghi vi phạm vào bảng `driver_violations` (`violation_type = 'NO_SHOW_WITH_PASSENGERS'`).
    - Kích hoạt chế tài bậc thang đối với tài xế (`driver_profiles`):
      - Strike 1: Cảnh báo + tạm khóa quyền tạo chuyến 24h + giảm tỷ lệ hoàn thành chuyến.
      - Strike 2: Cảnh báo nghiêm khắc + tạm khóa quyền tạo chuyến 72h.
      - Strike 3: Thu hồi tư cách tài xế (`isApproved = false`, bắt buộc Admin xét duyệt lại thủ công).
- **Admin Compliance & Risk Monitoring Portal**:
  - **Driver Health Scorecard**: Hiển thị tổng quan uy tín trên trang cá nhân tài xế (Tỷ lệ hoàn thành, Tỷ lệ tự hủy, Tỷ lệ bỏ rơi No-Show, Số Strike vi phạm hiện tại, Thời gian tạm khóa `suspended_until`).
  - **Problematic Trips Feed**: Bộ lọc chuyến xe bất thường trên Admin Dashboard (`status IN ('CANCELLED', 'EXPIRED')` có khách đặt) để CSKH can thiệp hỗ trợ hành khách.
  - **Admin Action Controls**: Quyền gỡ phạt khiếu nại (`is_forgiven = true`, ghi chú lý do và admin giải quyết), khóa tài xế thủ công, và gửi cảnh báo trực tiếp.
- **Trip Lifecycle Stakeholder Notification Invariant**:
  - Mọi sự thay đổi trạng thái của Chuyến xe (`PUBLISHED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `EXPIRED`) BẮT BUỘC phải phát sinh Domain Event tương ứng để gửi thông báo kịp thời đến tất cả các bên liên quan (Tài xế và tất cả Hành khách có chỗ).

### 5.9 Push Notifications Architecture & Firebase Cloud Messaging (FCM) Integration
- **Mobile Device Push Token Flow**:
  - Sử dụng `expo-notifications` và `expo-device` để xin quyền thông báo hệ điều hành và trích xuất native FCM registration token (`Notifications.getDevicePushTokenAsync()`).
  - Thiết lập Android Notification Channel `routeshare_default` (High Importance, rung, chuông mặc định, badge).
  - Tự động gọi GraphQL mutation `registerPushToken(token, deviceType)` khi người dùng đăng nhập thành công (`usePushNotifications` hook tại root layout).
  - Gọi `unregisterPushToken(token)` khi đăng xuất.
- **Account Switching & Shared Device Security Invariant**:
  - Khi người dùng B đăng nhập trên thiết bị đã từng được người dùng A sử dụng, hệ thống tự động gán lại `user_push_tokens.user_id = B.id`, đảm bảo tuyệt đối không rò rỉ thông báo của tài khoản cũ sang tài khoản mới.
- **Backend Multicast & Automatic Token Pruning**:
  - `FirebaseNotificationService` sử dụng Firebase Admin SDK v13 (`firebase-admin/app`, `firebase-admin/messaging`) với batch multicast (tối đa 500 tokens/lô).
  - Tự động dọn dẹp các token hết hạn hoặc do người dùng gỡ ứng dụng khi Firebase trả về mã lỗi `messaging/registration-token-not-registered` hoặc `messaging/invalid-registration-token`.
- **Domain Event Handlers (`NotificationListener`)**:
  - `trip.departure.reminder`: Bắn push thông báo nhắc tài xế xuất phát trước 15 phút kèm deep-link mở chi tiết chuyến (`/trips/:id`).
  - `trip.no_show`: Bắn push cảnh báo vi phạm cho tài xế, đồng thời gửi thông báo xin lỗi & hoàn tiền 100% kèm gợi ý chuyến đi khác cho toàn bộ hành khách bị ảnh hưởng.
  - `trip.expired`: Bắn push thông báo đóng chuyến tự động khi hết hạn 15 phút mà không có người đặt.

---

## 6. THREE SEPARATE STATE MACHINES

1. **Trip Lifecycle**:
   $$\\text{DRAFT} \\longrightarrow \\text{PUBLISHED} \\longrightarrow \\text{IN\\_PROGRESS} \\longrightarrow \\text{COMPLETED}$$
   $$\\text{PUBLISHED} \\longrightarrow \\text{EXPIRED} \\quad (\\text{quá hạn khởi hành 15 phút mà không có khách})$$
   $$\\text{PUBLISHED} \\longrightarrow \\text{CANCELLED} \\quad (\\text{tài xế hủy hoặc Driver No-Show})$$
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
4. **Peer & Self Code Review Discipline**: Mọi đánh giá và triển khai mã nguồn phải luôn thực hiện theo tiêu chuẩn review nghiêm ngặt:
   - **Lỗ hổng (Vulnerabilities)**: Rà soát race condition (đặt ghế, thanh toán ví), bypass phân quyền (`@CurrentUser()`), lỗi transaction rollback, hở PII, và vi phạm state machine.
   - **Nút thắt cổ chai (Bottlenecks)**: Phát hiện N+1 queries trong GraphQL/TypeORM (bắt buộc dùng DataLoader), thiếu index (GIST PostGIS / B-tree), transaction locking (`FOR UPDATE`) quá mức, block event loop và render cascade trên mobile.
   - **Điểm mạnh & Điểm yếu (Quality Assessment)**: Đánh giá tuân thủ Modular Monolith & Domain Engines (`CostSharingEngine`, `RouteMatchingEngine`), tách bạch trách nhiệm, nợ kỹ thuật và chuẩn hóa thông báo tiếng Việt.


## Implementation boundary: lifecycle/notification hardening (08/10/2026)
- Trip expiry and its unpenalized violation record are committed atomically. Notification events run after commit; delivery retries are at-least-once, not exactly-once or a durable outbox.
- Driver no-show recording locks the driver profile and deduplicates by trip/type; strike three changes approval to REJECTED until admin review.
- Token registration is an atomic upsert. Unregistration requires authenticated ownership, protecting a shared device from stale logout requests.
- Booking/payment modules are not implemented yet. A no-show job with reserved seats fails visibly and leaves trip state unchanged until atomic booking cancellation and real passenger lookup are available. This is an implementation limitation, not a replacement for the full no-show business flow above.
- Passenger notifications do not claim completed refunds without a recorded refund result.

## Profile and KYC media security — 08/10/2026
- Ảnh lưu blob key đúng storage, chủ sở hữu và mục đích; KYC chỉ cho chủ hồ sơ/ADMIN đọc. SAS đọc 15 phút; token cũ phải thu hồi riêng trên Azure.
- Hồ sơ chỉ sửa tên/avatar/bio/ngày sinh/giới tính; tên không null/rỗng, ngày sinh hợp lệ và không ở tương lai. Bỏ qua giữ nguyên, null chỉ xóa trường nullable; xác minh số điện thoại và đồng bộ Google dùng hàm riêng.
- Hành lý mặc định theo xe: xe máy SMALL, ô tô MEDIUM; xe máy chỉ nhận SMALL/NO_LUGGAGE.
- Reset tài xế chỉ dev/test, có tài khoản đích, preview mặc định và transaction; từ chối tài khoản có lịch sử chuyến/vi phạm.

## Điều hướng Đăng chuyến từ Trang chủ — 10/10/2026
- Nút Đăng chuyến ở Trang chủ mở /(tabs)/publish khi isDriverApproved là true; khi chưa được duyệt mở /driver-profile. Tái sử dụng trạng thái Me trong Apollo cache/phiên đăng nhập; BE vẫn kiểm tra quyền tạo chuyến.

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

## System config đợt 1 — 11/10/2026
- BE quản lý 4 tham số: giá sàn/trần, bán kính tìm mặc định và thời gian khởi hành tối thiểu. App/admin dùng field GraphQL cố định; key và mặc định quản lý tập trung tại BE.
- Thiếu dòng cấu hình dùng mặc định: 800đ, 2.500đ, 5km, 15 phút. Cấu hình không hợp lệ/lỗi database phải báo lỗi, không fallback. Giá sàn không vượt giá trần; trần tìm kiếm cố định 5km.
- Chính sách mới áp dụng tạo/tìm chuyến mới, không sửa giá/lịch chuyến đã đăng. Bỏ qua radius dùng cấu hình; radius chọn rõ ràng vẫn chịu trần 5km. Admin cập nhật có phân quyền và transaction. Thời gian khởi hành tối thiểu cho phép cấu hình 1–1.440 phút.

## Yêu cầu điểm dừng và lịch trình — 11/10/2026 (đang thiết kế)
- Đã chốt chế độ duyệt: tài xế bật tự động duyệt thì mọi booking đáp ứng điều kiện tuyến, thời gian, ghế và các điều kiện đặt chỗ được duyệt tự động, kể cả điểm đón/trả khách tự chọn dọc tuyến. Tài xế chịu trách nhiệm khả năng dừng đón/trả; không thêm bước duyệt địa điểm riêng hoặc giới hạn tự động duyệt vào mốc tài xế đã đăng. Chế độ thủ công: tài xế xem trước booking và duyệt/từ chối.
- Điểm dừng tài xế lên lịch chỉ là nơi ghé/nghỉ tùy chọn; không phải danh sách điểm đón/trả bắt buộc, không quyết định chế độ duyệt booking. Việc dừng vẫn phải được phản ánh trong giờ xe dự kiến đi qua các vị trí phía sau và giờ kết thúc chuyến.

- Điểm dừng tài xế thêm là mốc lịch trình tùy chọn, không giới hạn toàn bộ nơi đón/trả khách. Yêu cầu sản phẩm cho phép hành khách chọn vị trí dọc tuyến có thể dừng hợp lệ; không mặc nhiên coi mọi tọa độ trên polyline là nơi dừng hợp lệ. Thiết kế kỹ thuật ghép chuyến, giữ ghế và chia chi phí dọc tuyến chưa hoàn tất; hiện code vẫn ghép theo các trip_stops.
- Hệ thống tính giờ đến dự kiến từng điểm dừng. Tài xế chọn giờ rời điểm dừng, không nhập số phút dừng; giờ rời không trước giờ đến và không sau giờ đến quá giới hạn system config, mặc định 30 phút mỗi điểm. Giá trị 30 phút này không phải buffer chống trùng lịch.
- Đã duyệt thiết kế đợt A: tối đa 5 điểm nghỉ; maxStopWaitMinutes là số nguyên 1..1440, mặc định 30. Giữ giờ rời đã chọn khi còn hợp lệ; nếu tuyến/ETA thay đổi làm giờ rời sai thì chặn đăng và yêu cầu chọn lại, không tự đổi giờ hẹn. Admin đổi giới hạn không tự sửa chuyến đã đăng. Đợt B matching/booking dọc tuyến cần thiết kế kỹ thuật riêng; đợt A đã triển khai trên nhánh feat/trip-waypoints-schedule, chưa merge; đợt B chưa triển khai.
- Làm rõ đã thống nhất: hệ thống kiểm tra sự phù hợp tuyến/chiều đi và tính thời gian, ghế, giá; không tự xác nhận tính hợp pháp của nơi dừng. Tài xế chịu trách nhiệm xác nhận nơi đón/trả an toàn, hợp lệ và trao đổi vị trí thay thế khi cần. Giới hạn giờ rời áp dụng mốc dừng tài xế lên lịch, không tự áp dụng mọi lần đón/trả khách. trip_route_legs lưu metadata di chuyển để tính tuyến/lịch; không thay booking_segments hoặc trạng thái giữ ghế.


## Minh bạch lịch nghỉ cho hành khách — đã xác nhận 12/10/2026
- Trước khi xác nhận đặt chỗ và khi xem booking, hành khách phải thấy tất cả điểm nghỉ tài xế đã lên lịch trong chặng mình đi, theo thứ tự, gồm vị trí/tên, giờ đến, giờ rời và thời gian nghỉ dự kiến. Không chỉ hiển thị điểm đón/trả.
- Giờ đến điểm trả khách phải tính đủ thời gian di chuyển và các khoảng nghỉ ảnh hưởng trước điểm trả; chỉ các khoảng nghỉ từ lúc đón đến lúc trả mới tính vào thời lượng hành khách ngồi trên chuyến. Khoảng nghỉ trước điểm đón ảnh hưởng giờ đón; khoảng nghỉ sau điểm trả không ảnh hưởng giờ đến của khách.
- FE dùng lịch đã lưu do BE trả về; không bỏ thời gian nghỉ hoặc cộng hai lần. Ví dụ A 08:00, đi A–B 30 phút, nghỉ B 15 phút, đi B–C 45 phút: đến B 08:30, rời B 08:45, đến C 09:30.
- ETA là thời gian dự kiến có tính nghỉ, không cam kết thời gian đến thực tế tuyệt đối. Chưa có thiết kế cập nhật ETA thời gian thực hoặc sửa lịch sau booking trong phạm vi này.
- Trạng thái triển khai: đợt A có engine tính lịch và lưu giờ đến/rời; luồng booking và hiển thị lịch nghỉ theo chặng hành khách chưa triển khai, phải kiểm thử các trường hợp trên trước khi tuyên bố hoàn tất.


## Tiến trình chạy thử — 12/10/2026
- Người dùng tự chạy FE/BE. Agent phải tắt các server/build watcher do mình khởi động khi không còn dùng hoặc kết thúc kiểm tra; xác minh đúng tiến trình trước khi dừng, không tắt tiến trình người dùng tự chạy.


## Điểm nghỉ gần tuyến — yêu cầu 12/10/2026
- Tài xế xác nhận tuyến A–B trước khi thêm điểm nghỉ. Admin cấu hình khoảng cách tối đa từ điểm nghỉ tới vị trí gần nhất trên tuyến đã xác nhận; mặc định 1 km. Đây là khoảng cách tới đường tuyến, không phải khoảng cách tới điểm xuất phát/đích hoặc quãng đường xe phải vòng thêm.
- Map chọn điểm nghỉ phải hiển thị tuyến tham chiếu và phản hồi trực quan ngay về vùng được phép/độ lệch của vị trí đang chọn, tránh chỉ báo lỗi sau khi xác nhận. FE hỗ trợ chọn; BE vẫn kiểm tra ràng buộc khi nhận request.
- Đã duyệt luồng: tuyến gốc A–B cố định cho mọi điểm nghỉ; tuyến qua điểm nghỉ tính ETA thực tế. Map hiện vùng hợp lệ, khóa xác nhận ngoài vùng; chọn giờ rời rõ ràng sau thêm điểm. Đổi A/B phải xác nhận lại và kiểm tra draft. Thiết kế và kế hoạch đã duyệt; code khắc phục đã chuyển về thư mục FE/BE gốc trên feat/route-bound-waypoints để test/review, chưa commit/push.


## Phạm vi và chốt lịch khi đăng chuyến — 12/10/2026
- Đợt khắc phục điểm nghỉ hiện tại chỉ làm luồng tài xế tạo chuyến; chọn điểm nghỉ làm điểm đón của hành khách để lại luồng booking sau.
- Mọi bổ sung điểm nghỉ và lựa chọn giờ rời phải hoàn tất trong bản nháp trước khi đăng. Sau khi tạo chuyến thành công, tài xế không được bổ sung điểm nghỉ hoặc nội dung lịch trình mới vào chuyến đã tạo. Không tự diễn giải quy tắc này thành cấm hủy chuyến theo nghiệp vụ hiện có.


## Gợi ý điểm nghỉ — phạm vi 12/10/2026
- Đã đồng ý để gợi ý địa điểm nghỉ tự động sang đợt sau, không thêm AI hoặc API tìm POI trong đợt khắc phục hiện tại.
- Đợt này tập trung xác nhận tuyến trước khi thêm điểm nghỉ, map hiển thị tuyến/vùng chọn theo giới hạn admin mặc định 1 km, phản hồi hợp lệ ngay và chọn giờ rời rõ ràng. Tài xế tự tìm địa chỉ hoặc chọn trên map.


## Review trước commit — 12/10/2026
- Chuẩn bị thay đổi và kiểm tra, cho người dùng review trước; chỉ commit khi người dùng xác nhận rõ cho phép commit. Duyệt ý tưởng, thiết kế hoặc kế hoạch không tự cấp quyền commit, push hoặc merge. Không tự amend, squash hay bỏ commit hiện có.
- Thiết kế docs/superpowers/specs/2026-10-12-route-bound-waypoints-design.md đã được duyệt. Lập kế hoạch triển khai inline để review; chưa triển khai hoặc commit kế hoạch.


## UI đăng chuyến 5 bước — đã duyệt 12/10/2026
- Luồng FE: 1 xe/ghế/hành lý; 2 A/B và ngày/giờ; 3 xem và xác nhận tuyến gốc trước khi thêm điểm nghỉ, chọn vị trí và giờ rời; 4 xem tuyến thực qua điểm nghỉ, lịch đầy đủ và nhập đơn giá trong range system config; 5 chế độ duyệt booking, ghi chú, tóm tắt và đăng. Điểm nghỉ tùy chọn, không tự đăng ở bước 4.
- Thanh tiến độ 5 bước có trên mọi bước. A xanh/B đỏ thống nhất ô địa chỉ và map; điều khiển map bằng icon sát phía trên dưới header. Mỗi bước một CTA chính, quay lại bằng mũi tên. Picker phải thấy thông tin, tọa độ ghim nhỏ mờ cập nhật và xác nhận; ngoài vùng báo rõ, chặn xác nhận.
- Chỉ commit/push sau người dùng review và yêu cầu rõ ràng.

## Agent instruction maintenance
- Keep AGENTS.md files in English and concise. Preserve durable security, architecture, workflow, and business constraints; keep detailed feature flows, examples, and implementation history in the master context or existing design documents.
