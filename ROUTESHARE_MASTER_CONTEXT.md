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
- **Driver Settlement & Platform Fee**: Platform fee is deducted from the Driver's earnings during settlement deduction.

---

## 2. SYSTEM ARCHITECTURE & TECH STACK

### 2.1 Backend Architecture
- **Modular Monolith + Event-Driven**: Single deployable NestJS backend with internal domain event dispatching.
- **NO Microservices**: Do NOT split the backend into independent microservices.
- **Framework**: NestJS (TypeScript).
- **API Style**: GraphQL Code-First (Resolvers only translate requests, business logic lives in Services/Domain Engines).
- **ORM & Database**: TypeORM with AWS RDS PostgreSQL + PostGIS (Geometry & Spatial indexing).
- **Event Bus Subsystem (`src/core/events/`)**:
  - Interface: `IEventBus` (publish, publishAll).
  - Default Active Adapter: `InMemoryEventBusAdapter` powered by `@nestjs/event-emitter`.
  - Base Event: `DomainEvent` (auto UUID v4 `eventId`, `occurredAt` timestamp).
  - Scope Rule: Domain events MUST ONLY be emitted for meaningful business milestones and asynchronous side-effects (notifications, audit, wallet, SOS). Never emit events for pure synchronous CRUD operations or queries.

### 2.2 Mobile & Web
- **Mobile**: React Native (Expo) + NativeWind v4 (TailwindCSS) + Apollo Client.
- **Web**: Next.js / React (Admin Management Portal).
- **UI Localization**: 100% Vietnamese strings, labels, and friendly error messages.

---

## 3. AUTHENTICATION & IDENTITY SYNCHRONIZATION (CLERK + RDS)

### 3.1 Architecture & Token Verification
- **Identity Provider**: Clerk handles Google OAuth, Apple, Email/Password OTP.
- **Authoritative Database**: AWS RDS PostgreSQL (`users` and `profiles` tables) is the authoritative single source of truth for all business entities.
- **Sync Flow**: Mobile client sends Clerk Bearer session token to `syncCurrentUser(token, password?)` mutation.
- **Backend Verification**: Backend uses `@clerk/backend` (`verifyToken`) to verify token authenticity, fetch authentic details, and UPSERT into PostgreSQL.
- **Account Linking**: OAuth users have nullable `password_hash` and `phone_number`. Existing email accounts link automatically via `clerk_id`.
- **Password Policy**: Minimum 8 characters (`minLength >= 8`). No arbitrary complexity rules.
- **Security & Authorization**:
  - Always extract authenticated user via `@CurrentUser()` from JWT/Clerk context. Never trust client-supplied `userId`.
  - Authentication (`GqlJwtGuard`) must precede Authorization (`RolesGuard`).

---

## 4. COMPLETE DATABASE SCHEMA (DBML)

```dbml
// =====================================================
// 1. ENUMS
// =====================================================

enum user_role {
  PASSENGER
  DRIVER
  ADMIN
}

enum user_status {
  ACTIVE
  PENDING_VERIFICATION
  SUSPENDED
}

enum vehicle_type {
  MOTORBIKE
  CAR_4_SEATS
  CAR_7_SEATS
}

enum verification_type {
  NATIONAL_ID
  DRIVER_LICENSE
  VEHICLE_REGISTRATION
}

enum verification_status {
  PENDING
  APPROVED
  REJECTED
}

enum trip_status {
  DRAFT
  PUBLISHED
  IN_PROGRESS
  COMPLETED
  CANCELLED
}

enum stop_type {
  ORIGIN
  PICKUP_POINT
  DROPOFF_POINT
  DESTINATION
}

enum booking_status {
  PENDING
  APPROVED
  REJECTED
  CANCELLED
  COMPLETED
}

enum luggage_capacity {
  SMALL
  MEDIUM
  LARGE
}

enum chattiness_level {
  QUIET
  MODERATE
  TALKATIVE
}

enum payment_method {
  VNPAY
  MOMO
  INTERNAL_WALLET
}

enum payment_status {
  PENDING
  HELD
  RELEASED
  REFUNDED
}

enum payout_status {
  PENDING
  PROCESSING
  TRANSFERRED
  FAILED
}

enum report_status {
  OPEN
  UNDER_REVIEW
  RESOLVED
  DISMISSED
}

enum gender {
  MALE
  FEMALE
  OTHER
}

// =====================================================
// 2. USER & PROFILES & PREFERENCES
// =====================================================

Table users {
  id uuid [pk]
  clerk_id varchar [unique]
  phone_number varchar [unique]
  email varchar [unique]
  password_hash varchar
  role user_role [not null, default: 'PASSENGER']
  status user_status [not null, default: 'ACTIVE']
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}

Table profiles {
  id uuid [pk]
  user_id uuid [unique, not null]
  full_name varchar [not null]
  avatar_url varchar
  gender gender
  date_of_birth date
  bio text
  rating_as_driver decimal(3,2) [default: 5.00]
  rating_as_passenger decimal(3,2) [default: 5.00]
  total_rides_as_driver int [default: 0]
  total_rides_as_passenger int [default: 0]
  is_phone_verified boolean [default: false]
  is_identity_verified boolean [default: false]
  is_driver_verified boolean [default: false]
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
// 3. VEHICLES & VERIFICATIONS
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
  verification_status verification_status [default: 'PENDING']
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}

Table verifications {
  id uuid [pk]
  user_id uuid [not null]
  vehicle_id uuid
  type verification_type [not null]
  document_number varchar [not null]
  front_photo_url varchar [not null]
  back_photo_url varchar
  expiry_date date
  status verification_status [default: 'PENDING']
  reject_reason text
  reviewed_by uuid
  reviewed_at timestamp
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}

Table driver_payout_accounts {
  id uuid [pk]
  driver_id uuid [unique, not null]
  bank_name varchar [not null]
  bank_account_number varchar [not null]
  bank_account_holder varchar [not null]
  is_verified boolean [default: false]
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}

// =====================================================
// 4. TRIPS, STOPS, LEGS & PRICING
// =====================================================

Table trips {
  id uuid [pk]
  driver_id uuid [not null]
  vehicle_id uuid [not null]
  departure_time timestamp [not null]
  estimated_arrival_time timestamp [not null]
  total_seats_offered int [not null]
  max_two_in_back boolean [default: true]
  luggage_allowed luggage_capacity [default: 'MEDIUM']
  is_instant_booking boolean [default: false]
  route_geometry "geometry(LineString, 4326)"
  total_distance_km decimal(6,2) [not null]
  total_duration_minutes int [not null]
  status trip_status [default: 'PUBLISHED']
  driver_notes text
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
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
  distance_km decimal(5,2) [not null]
  available_seats int [not null]

  indexes {
    (trip_id, sequence) [unique]
  }
}

Table trip_pricing {
  id uuid [pk]
  trip_id uuid [not null]
  from_stop_id uuid [not null]
  to_stop_id uuid [not null]
  distance_km decimal(6,2) [not null]
  price_per_seat decimal(10,2) [not null]
  recommended_price decimal(10,2) [not null]

  indexes {
    (trip_id, from_stop_id, to_stop_id) [unique]
  }
}

// =====================================================
// 5. BOOKINGS & SEGMENT ALLOCATION
// =====================================================

Table bookings {
  id uuid [pk]
  booking_code varchar [unique, not null]
  trip_id uuid [not null]
  passenger_id uuid [not null]
  pickup_stop_id uuid [not null]
  dropoff_stop_id uuid [not null]
  seats_booked int [not null, default: 1]
  total_amount decimal(12,2) [not null]
  platform_fee decimal(10,2) [not null]
  driver_earnings decimal(12,2) [not null]
  status booking_status [default: 'PENDING']
  cancellation_reason text
  cancelled_by uuid
  requested_at timestamp [default: `now()`]
  confirmed_at timestamp
  cancelled_at timestamp
  completed_at timestamp
  expires_at timestamp

  indexes {
    trip_id
    passenger_id
  }
}

Table booking_segments {
  id uuid [pk]
  booking_id uuid [not null]
  trip_leg_id uuid [not null]
  allocated_price decimal(10,2) [not null]

  indexes {
    (booking_id, trip_leg_id) [unique]
  }
}

// =====================================================
// 6. PAYMENTS & SETTLEMENTS
// =====================================================

Table payments {
  id uuid [pk]
  booking_id uuid [unique, not null]
  payer_id uuid [not null]
  payee_id uuid [not null]
  amount decimal(12,2) [not null]
  method payment_method [not null]
  status payment_status [default: 'PENDING']
  external_transaction_id varchar
  paid_at timestamp
  held_at timestamp
  released_at timestamp
  refunded_at timestamp
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}

Table payment_transactions {
  id uuid [pk]
  payment_id uuid [not null]
  action varchar [not null]
  amount decimal(12,2) [not null]
  gateway_response jsonb
  created_at timestamp [default: `now()`]
}

Table settlements {
  id uuid [pk]
  payment_id uuid [not null]
  driver_id uuid [not null]
  gross_amount decimal(12,2) [not null]
  platform_fee decimal(10,2) [not null]
  net_payout decimal(12,2) [not null]
  payout_status payout_status [default: 'PENDING']
  payout_batch_id varchar
  transferred_at timestamp
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}

// =====================================================
// 7. REVIEWS, CHAT, SAFETY & REPORTS
// =====================================================

Table reviews {
  id uuid [pk]
  trip_id uuid [not null]
  booking_id uuid [not null]
  reviewer_id uuid [not null]
  reviewee_id uuid [not null]
  rating int [not null]
  comment text
  cleanliness_rating int
  punctuality_rating int
  communication_rating int
  created_at timestamp [default: `now()`]

  indexes {
    (trip_id, reviewer_id, reviewee_id) [unique]
  }
}

Table trip_conversations {
  id uuid [pk]
  trip_id uuid [not null]
  participant_one_id uuid [not null]
  participant_two_id uuid [not null]
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]

  indexes {
    (trip_id, participant_one_id, participant_two_id) [unique]
  }
}

Table trip_messages {
  id uuid [pk]
  conversation_id uuid [not null]
  sender_id uuid [not null]
  message_text text [not null]
  is_read boolean [default: false]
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
  is_active boolean [default: true]
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}

Table sos_events {
  id uuid [pk]
  trip_id uuid [not null]
  user_id uuid [not null]
  current_location "geometry(Point, 4326)" [not null]
  triggered_at timestamp [default: `now()`]
  resolved_at timestamp
  notes text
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
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}

Table system_settings {
  id uuid [pk]
  setting_key varchar [unique, not null]
  setting_value text [not null]
  description text
  updated_by uuid
  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}

// =====================================================
// 8. RELATIONSHIPS & FOREIGN KEYS
// =====================================================

Ref: profiles.user_id - users.id
Ref: user_preferences.user_id - users.id
Ref: vehicles.owner_id > users.id
Ref: verifications.user_id > users.id
Ref: verifications.vehicle_id > vehicles.id
Ref: verifications.reviewed_by > users.id
Ref: driver_payout_accounts.driver_id - users.id

Ref: trips.driver_id > users.id
Ref: trips.vehicle_id > vehicles.id
Ref: trip_stops.trip_id > trips.id
Ref: trip_legs.trip_id > trips.id
Ref: trip_legs.from_stop_id > trip_stops.id
Ref: trip_legs.to_stop_id > trip_stops.id
Ref: trip_pricing.trip_id > trips.id
Ref: trip_pricing.from_stop_id > trip_stops.id
Ref: trip_pricing.to_stop_id > trip_stops.id

Ref: bookings.trip_id > trips.id
Ref: bookings.passenger_id > users.id
Ref: bookings.pickup_stop_id > trip_stops.id
Ref: bookings.dropoff_stop_id > trip_stops.id
Ref: bookings.cancelled_by > users.id
Ref: booking_segments.booking_id > bookings.id
Ref: booking_segments.trip_leg_id > trip_legs.id

Ref: payments.booking_id - bookings.id
Ref: payments.payer_id > users.id
Ref: payments.payee_id > users.id
Ref: payment_transactions.payment_id > payments.id
Ref: settlements.payment_id > payments.id
Ref: settlements.driver_id > users.id

Ref: reviews.trip_id > trips.id
Ref: reviews.booking_id > bookings.id
Ref: reviews.reviewer_id > users.id
Ref: reviews.reviewee_id > users.id
Ref: trip_conversations.trip_id > trips.id
Ref: trip_conversations.participant_one_id > users.id
Ref: trip_conversations.participant_two_id > users.id
Ref: trip_messages.conversation_id > trip_conversations.id
Ref: trip_messages.sender_id > users.id

Ref: emergency_contacts.user_id > users.id
Ref: sos_events.trip_id > trips.id
Ref: sos_events.user_id > users.id
Ref: reports.reporter_id > users.id
Ref: reports.reported_user_id > users.id
Ref: reports.trip_id > trips.id
Ref: reports.booking_id > bookings.id
Ref: reports.resolved_by > users.id
Ref: system_settings.updated_by > users.id
```

---

## 5. CORE BUSINESS LOGIC & ENGINES

### 5.1 Route Matching Engine (Spatial PostGIS)
1. **Trip Route Creation**:
   - Driver inputs Start, End, and intermediate Stops.
   - External Routing API (Goong Map / OSRM / Mapbox) generates polyline $\to$ PostGIS `geometry(LineString, 4326)`.
   - Stops stored as `geometry(Point, 4326)` with sequence order.
   - Legs (`trip_legs`) created for every consecutive stop pair with initial `available_seats`.
2. **Passenger Search & Overlapping Buffer**:
   - Passenger queries pickup point $P_{pickup}$ and dropoff point $P_{dropoff}$ with radius buffer (e.g. 500m - 2km).
   - PostGIS query:
     ```sql
     WHERE ST_DWithin(ts_pickup.location, ST_SetSRID(ST_Point(lng1, lat1), 4326), radius)
       AND ST_DWithin(ts_dropoff.location, ST_SetSRID(ST_Point(lng2, lat2), 4326), radius)
       AND ts_pickup.sequence_order < ts_dropoff.sequence_order
     ```
   - Check segment seat availability: All `trip_legs` between `ts_pickup` and `ts_dropoff` must have `available_seats >= requested_seats`.

### 5.2 Fair Cost Sharing Engine
- **Principle**: Shared cost allocation, NOT commercial profit pricing.
- **Formula**:
  $$SegmentPrice = \frac{BaseCostPerKm \times LegDistance}{SharedOccupants}$$
- **Recommended Price Bounds**: System calculates benchmark range (`min_price`, `max_price`) based on fuel, tolls, and wear-and-tear. Driver cannot set arbitrary commercial prices.
- **Platform Fee**: Configurable percentage (e.g. 10%) deducted from Driver earnings upon settlement release.
  $$DriverEarnings = TotalAmount - PlatformFee$$

### 5.3 Three Separate State Machines
1. **Trip Lifecycle**:
   $$\text{DRAFT} \longrightarrow \text{PUBLISHED} \longrightarrow \text{IN\_PROGRESS} \longrightarrow \text{COMPLETED}$$
   $$\text{PUBLISHED} \longrightarrow \text{CANCELLED}$$
2. **Booking Lifecycle**:
   $$\text{PENDING} \longrightarrow \text{APPROVED} \longrightarrow \text{COMPLETED}$$
   $$\text{PENDING} \longrightarrow \text{REJECTED}$$
   $$\text{APPROVED} \longrightarrow \text{CANCELLED}$$
3. **Payment Lifecycle**:
   $$\text{PENDING} \longrightarrow \text{HELD} \longrightarrow \text{RELEASED}$$
   $$\text{HELD} \longrightarrow \text{REFUNDED}$$

### 5.4 Concurrency & Locking Invariant
- Seat booking and approvals MUST run inside database transactions with **Pessimistic Write Locking** (`SELECT ... FOR UPDATE`) or atomic decrement check (`UPDATE trip_legs SET available_seats = available_seats - $1 WHERE available_seats >= $1`).
- Invariant: `available_seats` MUST NEVER drop below 0.

---

## 6. DOMAIN MODULES DIRECTORY STRUCTURE

```text
src/
├── common/                  # Decorators, Filters, Guards, Pipes
│   ├── decorators/          # @CurrentUser(), @Public(), @Roles()
│   ├── filters/             # GqlExceptionFilter (Zero database leak)
│   ├── guards/              # GqlJwtGuard, RolesGuard
│   └── pipes/               # ValidationPipe (whitelist: true)
├── core/                    # Infrastructure singletons
│   ├── config/              # Joi validated environment variables
│   ├── database/            # TypeORM RDS Data Source & Migrations
│   ├── events/              # IEventBus, InMemoryEventBusAdapter, DomainEvent
│   └── graphql/             # Apollo Driver Code-First setup
├── modules/                 # Modular Monolith feature boundaries
│   ├── auth/                # Clerk token verification & local strategies
│   ├── users/               # User, Profile, UserPreferences
│   ├── vehicles/            # Vehicle management & document upload
│   ├── verifications/       # Admin verification workflow
│   ├── trips/               # Trip, Stops, Legs, Route matching
│   ├── bookings/            # Booking request, approval, segment seat locks
│   ├── payments/            # Escrow hold, release, refund, VNPAY/MoMo
│   ├── reviews/             # Dual rating & reputation
│   └── safety/              # Emergency contacts & SOS alerts
├── app.module.ts
└── main.ts
```

---

## 7. HIGH-VELOCITY ENGINEERING DISCIPLINE

1. **Immediate Direct Execution**:
   - Focus directly on user intent. Read only the specific target file(s) needed.
   - Do NOT spawn subagents for regular interactive tasks. Execute inline in the current session.
2. **Lean Test Discipline**:
   - Do NOT run full Jest test suites against remote AWS RDS for trivial changes or UI adjustments.
   - Only run full suites when completing major workflows, core engine refactors, or preparing production PRs.
3. **Production Standards**:
   - `synchronize: false` in production. Schema changes use TypeORM migrations.
   - Sensitive PII and tokens protected behind ownership checks.
   - UI strings, error messages, and labels must be 100% Vietnamese.
