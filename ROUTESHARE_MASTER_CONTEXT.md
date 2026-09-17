================================================================================
ROUTESHARE — MASTER PROJECT CONTEXT / AGENT HANDOFF
================================================================================

DOCUMENT PURPOSE
----------------
This document provides the complete project context for RouteShare.

Any AI coding agent working on RouteShare MUST read and understand this context
before making architectural, database, API, business-logic, or implementation
decisions.

The agent must NOT blindly implement features without understanding the business
domain, architecture, constraints, and previously established decisions.

When there is a conflict:

1. Explicit decisions made later in the project override earlier suggestions.
2. The current actual codebase overrides assumptions in this document.
3. Business requirements override implementation convenience.
4. Do not introduce new architecture/technology unless there is a concrete reason.
5. Prefer the simplest solution that satisfies the requirement.

================================================================================
1. PROJECT IDENTITY
================================================================================

Project name:
RouteShare

English title:
"RouteShare – An AI-Assisted, Stop-Based Carpooling Platform for
Cost-Sharing Among Private Vehicle Owners in Vietnam"

Vietnamese title:
"RouteShare – Nền tảng chia sẻ chi phí di chuyển theo tuyến đường và điểm dừng
có ứng dụng AI dành cho chủ xe cá nhân tại Việt Nam"

Project type:
Academic Capstone / Software Engineering Project

Expected project period:
09/2026 → 03/2027

Target team size:
4–5 Software Engineering students

Primary market/context:
Vietnam

Primary users:
- Drivers / private vehicle owners
- Passengers
- Administrators

Main product:
1. Mobile application for drivers and passengers
2. Web-based administration application

================================================================================
2. CORE PROBLEM
================================================================================

RouteShare is NOT a traditional ride-hailing platform.

The fundamental problem is:

Many private vehicle owners already travel from a fixed origin to a fixed
destination for personal purposes such as commuting to work or school.

Their vehicle may have empty seats.

At the same time, other people may need to travel along the same route.

Instead of the driver operating as a commercial driver-for-hire, RouteShare
allows the private vehicle owner to share part of the existing travel cost
with passengers whose requested journey overlaps with the driver's planned
route.

The platform therefore focuses on:

    EXISTING PRIVATE TRIP
            +
    AVAILABLE VEHICLE SEATS
            +
    OVERLAPPING ROUTE SEGMENTS
            +
    FAIR COST SHARING
            +
    TRUST / SAFETY
            =
    ROUTESHARE

The platform is NOT intended to turn private drivers into taxi drivers.

The driver should already have a planned trip.

Passengers join the existing route.

The passenger pays a proportional share of the travel cost rather than paying
a commercial transportation fare.

================================================================================
3. DIFFERENTIATION FROM RIDE-HAILING
================================================================================

Traditional ride-hailing:

    Passenger
        ↓
    Requests transportation
        ↓
    Platform dispatches driver
        ↓
    Driver performs transportation service
        ↓
    Passenger pays commercial fare

RouteShare:

    Driver already plans:
        A → B

        ↓

    Driver publishes:
        A → Stop1 → Stop2 → Stop3 → B

        ↓

    Passenger requests:
        Stop1 → Stop3

        ↓

    System finds route overlap

        ↓

    Passenger joins existing trip

        ↓

    Cost is shared according to travelled segment

        ↓

    Driver reduces personal travel expense
    Passenger gets cheaper transportation

This distinction MUST remain clear throughout the implementation.

Do not design RouteShare as Grab/Uber/Xanh SM clone.

================================================================================
4. CORE VALUE PROPOSITION
================================================================================

For drivers:

- Reduce personal travel cost.
- Utilize unused vehicle seats.
- Share existing travel expenses.
- Keep control over passengers.
- Approve/reject booking requests.
- Build trust through ratings.
- Receive transparent settlement records.

For passengers:

- Find people already traveling in the same direction.
- Pay only for the portion of the route they use.
- See transparent cost calculation.
- Get suggested pickup/drop-off points.
- Track the driver during the trip.
- Build trust through identity verification and ratings.

For the platform:

- Enable community-based carpooling.
- Reduce duplicated vehicle trips.
- Improve vehicle seat utilization.
- Provide transparent and fair cost sharing.
- Adapt carpooling to Vietnamese traffic and trust culture.

================================================================================
5. TARGET VIETNAMESE CONTEXT
================================================================================

RouteShare is designed specifically for Vietnam.

Important characteristics:

- Landmark-based addressing is common.
- Users may describe locations using landmarks instead of exact addresses.
- Traffic conditions can make route matching different from simple
  point-to-point distance matching.
- Trust between strangers is important.
- Users may care about verified identity, workplace/school affiliation,
  ratings, recommendations, etc.
- Major target cities include Ho Chi Minh City and Hanoi, with architecture
  capable of supporting additional cities.

The UI and UX should therefore prioritize Vietnamese users.

The system should support:

- Vietnamese language
- Local address conventions
- Landmark-based pickup/drop-off descriptions
- Practical pickup points
- Safety and trust information
- Clear cost explanations

================================================================================
6. ACTORS
================================================================================

There are three primary actors.

--------------------------------
6.1 DRIVER
--------------------------------

A Driver is a private vehicle owner who already plans to travel a route.

Main capabilities:

- Register account
- Verify identity
- Register vehicle
- Verify driving license
- Create trips
- Define origin
- Define destination
- Define intermediate stops
- Define departure/time window
- Define available seats
- Configure cost-sharing information
- View matched passengers
- Review booking requests
- Approve/reject passenger requests
- Chat with passengers
- Share live location during trip
- Receive trip/payment information
- Rate passengers
- View trip history
- View accumulated cost-sharing history
- View settlement records

--------------------------------
6.2 PASSENGER
--------------------------------

Main capabilities:

- Register account
- Verify identity
- Search trips
- Specify desired pickup point
- Specify desired drop-off point
- Specify time window
- Receive matched trips
- View route overlap
- View recommended pickup/drop-off points
- View estimated cost
- Understand cost formula
- Send booking request
- Receive booking result
- Chat with driver
- Track driver location
- Share trip status with emergency contacts
- Rate driver
- View trip history
- View payment records

--------------------------------
6.3 ADMINISTRATOR
--------------------------------

Main capabilities:

- Manage users
- Manage driver verification
- Manage passenger verification
- Manage vehicle verification
- Manage identity verification records
- Configure cost-sharing policies
- Configure service/platform fee policies
- Configure supported cities
- Configure supported routes
- Configure operating hours
- Monitor trips
- Review reports/complaints
- Resolve incidents
- Monitor system activities
- Generate statistics
- Generate revenue/platform reports
- Export system statistics

================================================================================
7. HIGH-LEVEL SYSTEM ARCHITECTURE
================================================================================

IMPORTANT:

The final implementation architecture has been intentionally chosen as:

    MONOLITHIC + EVENT-DRIVEN

The project is NOT a microservices architecture.

Do NOT split the backend into independent microservices unless explicitly
requested later.

Backend:
    NestJS

API:
    GraphQL

Mobile:
    React Native + Expo

Database:
    PostgreSQL

Database hosting:
    AWS RDS PostgreSQL

Architecture:
    Modular Monolith + Event-Driven internal architecture

Cloud/event infrastructure:
    AWS services may be used where appropriate.
    AWS EventBridge is the intended event bus for asynchronous/domain events
    where external/cloud event processing is needed.

Messaging/queue:
    AWS SQS may be used for asynchronous workloads that require queue
    semantics.

The exact event infrastructure should not be over-engineered.

The system should remain a single deployable NestJS backend while internally
using domain/application events where useful.

================================================================================
8. ARCHITECTURAL PHILOSOPHY
================================================================================

The backend should be treated as a:

    MODULAR MONOLITH

rather than a simple uncontrolled CRUD application.

Recommended conceptual structure:

    GraphQL Layer
          ↓
    Resolver
          ↓
    Application / Service Layer
          ↓
    Domain / Business Logic
          ↓
    Repository / ORM
          ↓
    PostgreSQL

Events can be emitted from important business operations:

    Service
       ↓
    Domain/Application Event
       ↓
    Event Handler
       ↓
    Side effect

For example:

    Booking approved
          ↓
    BookingApprovedEvent
          ↓
    Notification handler
          ↓
    Notify passenger

The event-driven architecture should be used where it provides clear value.

Do NOT turn every function into an event.

Avoid event-driven complexity for simple synchronous operations.

================================================================================
9. BACKEND TECHNOLOGY
================================================================================

Backend framework:
    NestJS

API style:
    GraphQL

GraphQL approach:
    NestJS GraphQL Code-First

Reason:

NestJS decorators can define the GraphQL schema directly from TypeScript.

Example conceptual structure:

    @Query(() => [User])
    users() {
        return this.userService.findAll();
    }

The GraphQL schema is the contract between frontend and backend.

The frontend should NOT depend on internal service method names.

For example:

    GraphQL:
        users

Backend:
        UserResolver.users()
            ↓
        UserService.findAll()
            ↓
        Repository
            ↓
        PostgreSQL

The FE only knows:

    users

It does not know:

    findAll()

================================================================================
10. GRAPHQL ARCHITECTURE
================================================================================

GraphQL usually uses one endpoint:

    POST /graphql

Different operations are distinguished by their GraphQL documents.

Example:

    query GetUsers {
        users {
            id
            username
            email
        }
    }

Another:

    query GetTrips {
        trips {
            id
            origin
            destination
        }
    }

Another:

    mutation CreateUser(...) {
        createUser(...) {
            id
            username
        }
    }

The endpoint remains /graphql.

The GraphQL operation changes.

Important concepts:

    Query
    Mutation
    Resolver
    Args
    Input
    ObjectType
    ResolveField
    Context
    Guard

================================================================================
11. GRAPHQL RESOLVER VS SERVICE
================================================================================

Resolvers are the GraphQL API entry point.

Services contain business/application logic.

Example:

    @Query(() => [User])
    users() {
        return this.userService.findAll();
    }

Flow:

    Frontend
       ↓
    GraphQL query
       ↓
    UserResolver
       ↓
    UserService
       ↓
    Repository
       ↓
    PostgreSQL

Do NOT put complex business logic directly inside resolvers.

Resolvers should generally translate GraphQL requests into application
operations.

Services should contain the actual business behavior.

================================================================================
12. GRAPHQL RELATIONS
================================================================================

For entities such as:

    User
      ├── Profile
      └── Posts

GraphQL may expose:

    user {
        id
        username
        profile {
            bio
        }
        posts {
            id
        }
    }

@ResolveField is NOT automatically required for every relation.

If the parent object already contains a resolvable property, GraphQL's default
field resolver may be enough.

Use @ResolveField when custom logic is needed.

Examples:

- Load relation from service
- DataLoader
- Authorization
- Computed fields
- Custom transformation
- Avoiding N+1 queries

Example:

    @ResolveField('profile')
    profile(@Parent() user: User) {
        return this.profileService.findByUserId(user.id);
    }

For large nested lists, consider DataLoader to avoid N+1 queries.

================================================================================
13. ORM / DATABASE & MASTER DATABASE SCHEMA
================================================================================

Database:
    PostgreSQL with PostGIS extension enabled

Hosting:
    AWS RDS PostgreSQL

ORM:
    TypeORM (Code-First database evolution via Migrations)

Architecture Pattern:
    BlaBlaCar-Standard Stop-Based Carpooling Domain Model.
    - Manages seat availability per route leg (trip_legs) instead of a flat trip integer.
    - Pre-computed sub-trip pricing matrix (trip_pricing) for instant search queries.
    - Explicit link between bookings and consumed legs (booking_segments).
    - Unified User model with travel preferences (chattiness, luggage, smoking, pets).
    - Separation of booking payment (payments), provider integration (payment_transactions),
      and driver distribution (settlements).

--------------------------------------------------------------------------------
FORMAL DATABASE SCHEMA DEFINITION (DBML)
--------------------------------------------------------------------------------

```dbml
// =====================================================
// 1. ENUMS (HỆ THỐNG DANH MỤC TRẠNG THÁI)
// =====================================================

Enum user_role {
  ADMIN
  USER
}

Enum user_status {
  ACTIVE
  SUSPENDED
  DEACTIVATED
}

Enum gender {
  MALE
  FEMALE
  OTHER
}

Enum chattiness_level {
  QUIET         // "Bla" - Thích yên tĩnh
  TALKATIVE     // "BlaBla" - Trò chuyện vừa phải
  VERY_CHATTY   // "BlaBlaBla" - Thích nói chuyện suốt chuyến
}

Enum luggage_capacity {
  NO_LUGGAGE
  SMALL
  MEDIUM
  LARGE
}

Enum vehicle_type {
  CAR_4_SEATS
  CAR_7_SEATS
  MOTORBIKE
}

Enum verification_type {
  IDENTITY_CARD
  DRIVER_LICENSE
  VEHICLE_REGISTRATION
}

Enum verification_status {
  NOT_SUBMITTED
  PENDING
  APPROVED
  REJECTED
}

Enum trip_status {
  DRAFT
  PUBLISHED
  IN_PROGRESS
  COMPLETED
  CANCELLED
}

Enum stop_type {
  ORIGIN
  INTERMEDIATE_STOP
  DESTINATION
}

Enum booking_status {
  PENDING
  CONFIRMED
  REJECTED
  CANCELLED
  COMPLETED
  EXPIRED
}

Enum payment_status {
  PENDING
  HELD
  RELEASED
  REFUNDED
  FAILED
  CANCELLED
}

Enum payment_method {
  MOMO
  VNPAY
  VIETQR
  CASH
}

Enum payment_provider {
  MOMO
  VNPAY
  MANUAL
}

Enum payment_transaction_type {
  PAYMENT_CAPTURE
  REFUND
}

Enum payment_transaction_status {
  PENDING
  SUCCESS
  FAILED
}

Enum settlement_status {
  PENDING
  PROCESSING
  COMPLETED
  FAILED
}

Enum review_role {
  AS_DRIVER
  AS_PASSENGER
}

Enum report_status {
  OPEN
  UNDER_REVIEW
  RESOLVED
  REJECTED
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

  // Trust statistics
  rating_as_driver decimal(3,2) [default: 5.00]
  rating_as_passenger decimal(3,2) [default: 5.00]
  total_rides_as_driver int [default: 0]
  total_rides_as_passenger int [default: 0]

  // Verification flags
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
// 3. VEHICLE & VERIFICATION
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


// =====================================================
// 4. TRIPS, STOPS & ROUTE (POSTGIS NATIVE)
// =====================================================

Table trips {
  id uuid [pk]
  driver_id uuid [not null]
  vehicle_id uuid [not null]

  departure_time timestamp [not null]
  estimated_arrival_time timestamp [not null]

  total_seats_offered int [not null]
  max_two_in_back boolean [default: true, note: 'Tối đa 2 người ở hàng ghế sau']
  luggage_allowed luggage_capacity [default: 'MEDIUM']
  is_instant_booking boolean [default: false]

  // PostGIS Spatial Route LineString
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

  // PostGIS Point GiST
  location "geometry(Point, 4326)" [not null]

  planned_arrival_time timestamp [not null]
  planned_departure_time timestamp [not null]

  indexes {
    (trip_id, sequence_order) [unique]
  }
}

// Quản lý ghế theo từng mắt xích phân đoạn liên tiếp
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

// Ma trận giá tra cứu tức thì cho mọi chặng con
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
    status
  }
}

Table booking_segments {
  id uuid [pk]
  booking_id uuid [not null]
  trip_leg_id uuid [not null]

  seats_booked int [not null]
  segment_amount decimal(12,2) [not null]

  indexes {
    (booking_id, trip_leg_id) [unique]
  }
}


// =====================================================
// 6. PAYMENT, GATEWAY & SETTLEMENTS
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
  status payment_status [not null, default: 'PENDING']

  transaction_reference varchar

  paid_at timestamp
  failed_at timestamp
  refunded_at timestamp

  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]

  indexes {
    booking_id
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

  created_at timestamp [default: `now()`]
  completed_at timestamp

  indexes {
    payment_id
    provider
    order_id
    transaction_id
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
  }
}

Table driver_payout_accounts {
  id uuid [pk]
  driver_id uuid [unique, not null]

  bank_name varchar [not null]
  account_number varchar [not null]
  account_holder_name varchar [not null]
  is_verified boolean [default: false]

  created_at timestamp [default: `now()`]
  updated_at timestamp [default: `now()`]
}


// =====================================================
// 7. TRUST, CHAT, SAFETY & ADMIN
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

  created_at timestamp [default: `now()`]

  indexes {
    (booking_id, reviewer_id) [unique]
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
// 8. RELATIONSHIPS (KHÓA NGOẠI HOÀN CHỈNH)
// =====================================================

// Users
Ref: user_preferences.user_id - users.id
Ref: vehicles.owner_id > users.id
Ref: verifications.user_id > users.id
Ref: verifications.vehicle_id > vehicles.id
Ref: verifications.reviewed_by > users.id
Ref: driver_payout_accounts.driver_id - users.id

// Trips
Ref: trips.driver_id > users.id
Ref: trips.vehicle_id > vehicles.id
Ref: trip_stops.trip_id > trips.id
Ref: trip_legs.trip_id > trips.id
Ref: trip_legs.from_stop_id > trip_stops.id
Ref: trip_legs.to_stop_id > trip_stops.id
Ref: trip_pricing.trip_id > trips.id
Ref: trip_pricing.from_stop_id > trip_stops.id
Ref: trip_pricing.to_stop_id > trip_stops.id

// Bookings
Ref: bookings.trip_id > trips.id
Ref: bookings.passenger_id > users.id
Ref: bookings.pickup_stop_id > trip_stops.id
Ref: bookings.dropoff_stop_id > trip_stops.id
Ref: bookings.cancelled_by > users.id
Ref: booking_segments.booking_id > bookings.id
Ref: booking_segments.trip_leg_id > trip_legs.id

// Payments & Settlements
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

// Safety & Reports
Ref: emergency_contacts.user_id > users.id
Ref: sos_events.trip_id > trips.id
Ref: sos_events.user_id > users.id
Ref: reports.reporter_id > users.id
Ref: reports.reported_user_id > users.id
Ref: reports.trip_id > trips.id
Ref: reports.booking_id > bookings.id
Ref: reports.resolved_by > users.id

// Settings
Ref: system_settings.updated_by > users.id
```

================================================================================
14. TYPESCRIPT PARTIAL<T> CONVENTION
================================================================================

A pattern such as:

    constructor(partial?: Partial<User>) {
        Object.assign(this, partial);
    }

is only a TypeScript convenience.

Partial<User> means all User properties become optional in the input object.

It is NOT the same thing as a GraphQL Input DTO.

For GraphQL APIs, prefer explicit Input types such as:

    CreateUserInput
    UpdateUserInput
    CreateTripInput
    CreateBookingInput

Do not expose database entities as uncontrolled request models.

Conceptually:

    UserEntity
          ↓
    Database model

    User
          ↓
    GraphQL response/object type

    CreateUserInput
          ↓
    GraphQL request model

================================================================================
15. AUTHENTICATION
================================================================================

Authentication mechanism:

    JWT + Passport

Important distinction:

    JWT
        = token mechanism / token format

    Passport
        = authentication framework / strategy abstraction

    Guard
        = gate that decides whether request can proceed

The project uses Passport because it provides standardized authentication
strategies and can later support multiple authentication mechanisms.

Potential strategies:

    LocalStrategy
    JwtStrategy
    GoogleStrategy
    AppleStrategy

At minimum:

    Local + JWT

Clerk OAuth & PostgreSQL Data Synchronization Architecture:
-----------------------------------------------------------
RouteShare uses a hybrid identity approach:
1. Client-Side Authentication via Clerk:
   - Supports Google OAuth, Apple, Email/Password, and OTP.
   - Manages MFA, session lifecycle, and token rotation.
2. Authoritative Database in PostgreSQL (AWS RDS):
   - All domain entities (Users, Profiles, Vehicles, Trips, Bookings, Wallets)
     reside in PostgreSQL.
3. Zero-Trust Synchronization Flow (syncCurrentUser Mutation):
   - Upon successful client login, Apollo Client attaches the Clerk session
     token in `Authorization: Bearer <token>`.
   - The client invokes `syncCurrentUser(token?: String)` GraphQL mutation.
   - Backend `AuthService.syncClerkUser` verifies the token with Clerk
     (`verifyToken(token, { secretKey })`).
   - Backend fetches verified user profile from Clerk API (`clerkClient.users.getUser`).
   - Backend performs UPSERT into PostgreSQL:
     * Finds user by `clerk_id`.
     * If not found, links existing user with matching `email` and assigns `clerk_id`.
     * If not found, creates new `User` with `role: PASSENGER`, `status: ACTIVE`.
     * Creates or updates `Profile` with `fullName` and `avatarUrl`.
4. Schema Flexibility for OAuth Users:
   - `users.phone_number` is nullable (collected later via profile / verification).
   - `users.password_hash` is nullable (no password stored for OAuth users).
   - `users.clerk_id` is unique and indexed.
5. 100% Vietnamese UI & Error Translation Invariant:
   - Every text element, placeholder, label, and error banner MUST be in Vietnamese.
   - Raw English errors from Clerk, AWS, or database MUST be caught and mapped
     via translateClerkError into polite, friendly Vietnamese.
   - For Google OAuth accounts without passwords attempting password login
     (strategy_for_user_invalid), the system explicitly informs:
     "Email này đã được đăng ký bằng tài khoản Google. Vui lòng nhấn nút 'Tiếp tục với Google' ở trên để đăng nhập."
6. Password Policy Invariant:
   - Password policy strictly requires a minimum of 8 characters (length >= 8).
   - No mandatory requirement for uppercase, lowercase, numbers, or special characters. Any 8+ character password is accepted.

================================================================================
16. LOGIN FLOW
================================================================================

GraphQL mutation:

    signIn(input)

Conceptual flow:

    Frontend
       ↓
    signIn(input)
       ↓
    AuthResolver
       ↓
    authService.validateLocalUser(input)
       ↓
    Find user
       ↓
    Verify password
       ↓
    User
       ↓
    authService.login(user)
       ↓
    generateToken(user.id)
       ↓
    JWT
       ↓
    Frontend

validateLocalUser:
    - Validate local credentials
    - Find user
    - Compare password
    - Reject invalid credentials

login:
    - Create authenticated session/token response

Do not combine credential validation and token generation conceptually into
one uncontrolled block.

================================================================================
17. JWT PAYLOAD
================================================================================

Current conceptual payload:

    {
        sub: {
            userId: 123
        }
    }

Here:

    sub
        = standard JWT "subject" claim

    userId
        = identifier of the authenticated user

Note:

JWT payload is NOT automatically the full User object.

Example:

    JWT payload
        ↓
    userId = 123
        ↓
    validateJwtUser(123)
        ↓
    Database
        ↓
    User object
        ↓
    request.user

The implementation may use:

    sub: userId

as a simpler conventional format if the codebase later decides to adopt it,
but consistency with the existing project should be prioritized.

================================================================================
18. JWT AUTHENTICATION FLOW
================================================================================

Full conceptual flow:

    React Native / Client
             │
             │ Authorization: Bearer <JWT>
             ▼
       GraphQL request
             │
             ▼
       GqlJwtGuard
             │
             ▼
       Passport JWT Strategy
             │
             ▼
       Extract token
             │
             ▼
       Verify JWT signature
             │
             ▼
       validate(payload)
             │
             ▼
       Extract userId
             │
             ▼
       validateJwtUser(userId)
             │
             ▼
       Database
             │
             ▼
       User object
             │
             ▼
       request.user = User
             │
             ▼
       Resolver
             │
             ▼
       Business logic

If authentication fails:

    Guard rejects request

The resolver should NOT execute.

================================================================================
19. AUTHENTICATION VS AUTHORIZATION
================================================================================

Authentication:

    "Who are you?"

Authorization:

    "Are you allowed to do this?"

JWT/Passport:
    Authentication

RolesGuard:
    Authorization

Example:

    JWT Guard
        ↓
    request.user = authenticated User
        ↓
    RolesGuard
        ↓
    check role
        ↓
    Resolver

================================================================================
20. CURRENT USER ACCESS
================================================================================

After JWT authentication:

    request.user

contains the authenticated user returned by the Passport strategy.

GraphQL context exposes the request.

Basic form:

    @Context() context

    const user = context.req.user;

A custom decorator can simplify this:

    @CurrentUser() user: User

Conceptual custom decorator:

    createParamDecorator(...)
        ↓
    GqlExecutionContext.create(ctx)
        ↓
    getContext()
        ↓
    req.user

Important:

@CurrentUser does NOT authenticate the user.

It only extracts the user that has already been authenticated by the guard.

Use:

    @CurrentUser()

instead of trusting:

    userId

from frontend when an operation means:

    "modify MY resource"

For example:

    updateMyProfile()

should derive the user identity from the authenticated request rather than
trusting an arbitrary userId supplied by the client.

================================================================================
21. AUTHORIZATION / ROLES
================================================================================

RolesGuard is responsible for authorization.

Example:

    @Roles('ADMIN')
    @UseGuards(...)
    someAdminOperation()

The guard reads role metadata through NestJS Reflector.

Conceptually:

    @Roles('ADMIN')
          ↓
    Metadata
          ↓
    Reflector
          ↓
    RolesGuard
          ↓
    request.user.role
          ↓
    authorization decision

If no roles are defined:

    return true

If required roles exist:

    user must satisfy the required role.

Authentication and authorization MUST remain separate concepts.

================================================================================
22. EXCEPTION HANDLING
================================================================================

NestJS already has default exception handling.

Do NOT create custom exception filters just because they exist.

Custom exception filters are useful for:

- Consistent error formatting
- Logging
- Monitoring
- Mapping exceptions
- Security
- GraphQL-specific error handling
- Infrastructure/business error separation

For GraphQL, errors are generally returned in the GraphQL response:

    {
        "data": null,
        "errors": [
            {
                "message": "User not found"
            }
        ]
    }

Business exceptions should be distinguishable from unexpected system errors.

Do not leak internal infrastructure details to clients.

================================================================================
23. MAIN ROUTESHARE BUSINESS FLOWS
================================================================================

The project has been conceptually divided into six major flows.

FLOW 1:
    Driver creates trip + system calculates route

FLOW 2:
    Passenger searches for trip + AI Route Matching

FLOW 3 + FLOW 4:
    Booking + Driver approval + Cost-sharing + Payment/Settlement

FLOW 5:
    Trip execution + Chat + Live Location + SOS

FLOW 6:
    Trip completion + Rating + Trust

IMPORTANT:
Flow 3 (Booking / Consent Gate / Driver approval) and Flow 4
(Cost-sharing / Settlement) should be treated as one connected business flow.

================================================================================
24. FLOW 1 — DRIVER CREATES TRIP
================================================================================

Driver wants to travel:

    Origin A
       ↓
    Stop 1
       ↓
    Stop 2
       ↓
    Stop 3
       ↓
    Destination B

Driver creates a trip with:

- Origin
- Destination
- Departure date/time
- Time window if applicable
- Intermediate stops
- Available seats
- Cost-sharing configuration
- Route information

The system should:

1. Validate input
2. Geocode locations
3. Calculate route
4. Determine route geometry
5. Store stops in route order
6. Calculate segment information
7. Make trip available for matching

Example:

    A ─── S1 ───── S2 ───── S3 ─── B

Each stop has an ordered position on the route.

The route is NOT simply a list of unrelated locations.

Order matters.

================================================================================
25. FLOW 2 — PASSENGER SEARCH + AI ROUTE MATCHING
================================================================================

Passenger requests:

    Pickup: P1
    Dropoff: P2
    Time: T

Example:

Driver route:

    A → B → C → D → E

Passenger:

    B → D

The system determines:

    Driver route:
    A ── B ── C ── D ── E
         └────────┘
         passenger segment

Matching should consider:

- Pickup proximity
- Dropoff proximity
- Route overlap
- Direction
- Time compatibility
- Driver available seats
- Trip status
- Verification/trust requirements
- Potential detour

The result should be ranked rather than simply returned as an unordered list.

================================================================================
26. AI ROUTE MATCHING
================================================================================

"AI-assisted" does NOT necessarily mean using a large language model.

The matching engine may combine:

- Geospatial calculations
- Route geometry
- Distance
- Route overlap
- ETA/time
- Detour
- Ranking/scoring
- Optimization
- Rule-based logic
- Machine learning if justified later

A practical MVP should prioritize deterministic and explainable route matching.

Example conceptual score:

    MatchScore =
        routeOverlapScore
        + pickupProximityScore
        + dropoffProximityScore
        + timeCompatibilityScore
        - detourPenalty

The exact mathematical formula must be designed and validated before coding.

Do not invent an arbitrary "AI" implementation just to claim AI.

The system must be explainable.

================================================================================
27. PICKUP / DROPOFF RECOMMENDATION
================================================================================

The system should recommend pickup/dropoff points that minimize driver detour.

Example:

Driver route:

    A -------- B -------- C -------- D

Passenger requests a location slightly away from B.

Instead of forcing:

    Driver → exact passenger address → route

the system may recommend:

    Passenger pickup:
        near B

This can reduce:

- Driver detour distance
- Driver detour time
- Route deviation

The recommendation should balance:

- Passenger walking/accessibility
- Driver detour
- Safety
- Landmark clarity
- Practical pickup location

The recommendation should NOT optimize only for mathematical distance.

================================================================================
28. FLOW 3 + 4 — BOOKING + APPROVAL + COST + PAYMENT
================================================================================

This is a major business flow.

Conceptual:

    Passenger finds trip
            ↓
    Passenger sees estimated cost
            ↓
    Passenger sends booking request
            ↓
    Booking enters PENDING
            ↓
    Driver reviews request
            ↓
       ┌───────────────┐
       │               │
     APPROVE         REJECT
       │               │
       ▼               ▼
    Booking        Booking rejected
    confirmed
       │
       ▼
    Payment / Wallet hold
       │
       ▼
    Trip execution
       │
       ▼
    Trip completed
       │
       ▼
    Settlement
       │
       ▼
    Rating

The exact payment timing must respect the booking/payment state machine.

================================================================================
29. DRIVER APPROVAL
================================================================================

Default conceptual model:

Passenger requests booking.

Driver can:

    APPROVE
    REJECT

The system should support a future option for:

    AUTO-APPROVE

if the driver chooses it.

However, automatic approval MUST still respect:

- Seat availability
- Verification
- Trip state
- Booking rules
- Capacity
- Safety constraints

Do not bypass consent/approval requirements accidentally.

================================================================================
30. BOOKING STATE MACHINE
================================================================================

Potential states:

    PENDING
    APPROVED
    REJECTED
    CANCELLED
    EXPIRED
    COMPLETED
    FAILED

Payment states should be separated from booking states.

Do NOT overload one status field to represent everything.

Example:

    Booking.status
        = APPROVED

    Payment.status
        = HELD

This is cleaner than:

    Booking.status = APPROVED_AND_PAYMENT_HELD

================================================================================
31. COST SHARING MODEL
================================================================================

This is one of RouteShare's core differentiators.

The passenger should NOT simply pay a flat arbitrary price.

Cost should be related to:

- Distance traveled
- Segment traveled
- Number of co-riders on the segment
- Configured cost-sharing rate
- Platform fee if applicable

Basic conceptual principle:

    Passenger cost ∝ traveled distance

But because multiple passengers can board/leave at different points, the
calculation must be segment-based.

================================================================================
32. SEGMENT-BASED COST SHARING
================================================================================

Example driver route:

    A ---- B ---- C ---- D ---- E

Suppose:

Driver travels:

    A → E

Passenger 1:

    A → E

Passenger 2:

    B → D

Passenger 3:

    C → E

Divide the route into segments:

    A-B
    B-C
    C-D
    D-E

Occupancy:

    A-B:
        Driver + Passenger 1

    B-C:
        Driver + Passenger 1 + Passenger 2

    C-D:
        Driver + Passenger 1 + Passenger 2 + Passenger 3

    D-E:
        Driver + Passenger 1 + Passenger 3

The total cost allocated to each passenger should be calculated from the
segments that passenger actually traveled.

This is much fairer than:

    total trip cost / total number of passengers

because passengers do not necessarily travel the same distance.

================================================================================
33. FAIR COST ALLOCATION
================================================================================

A conceptual approach:

    Route total cost
        ↓
    Divide into route segments
        ↓
    Determine cost of each segment
        ↓
    Determine passenger occupancy on each segment
        ↓
    Allocate segment cost
        ↓
    Sum each passenger's traveled segments
        ↓
    Add applicable platform fee
        ↓
    Final passenger amount

Example:

    Segment cost = distance × costRate

Then:

    PassengerSegmentShare
        = SegmentCost × allocationRatio

The exact allocation ratio must be formally specified.

Important:

The driver should NOT necessarily receive profit.

The model is cost-sharing.

The implementation must respect the academic/business definition of
cost-sharing rather than accidentally creating commercial transportation
pricing.

================================================================================
34. COST TRANSPARENCY
================================================================================

Passenger should see WHY they pay the amount.

Example UI:

    Estimated shared cost

    Route:
        Stop B → Stop D

    Distance:
        12.4 km

    Shared segments:
        B → C
        C → D

    Estimated trip cost:
        xxx VND

    Platform fee:
        xxx VND

    Total:
        xxx VND

The exact formula should be accessible.

Do not simply display:

    "You pay 87,000 VND"

without explanation.

Transparency is an important product principle.

================================================================================
35. DRIVER COST CONFIGURATION
================================================================================

There was discussion about:

    Driver sets cost
    VS
    System calculates cost

The recommended product direction is:

    System provides a controlled/calculated cost-sharing basis
    +
    Driver may configure allowed cost-sharing parameters where permitted
    +
    Admin controls policy/rate limits

Avoid allowing arbitrary commercial pricing that turns RouteShare into
ride-hailing.

Any driver-configurable rate must be constrained by the platform's
cost-sharing policy.

================================================================================
36. PLATFORM FEE
================================================================================

RouteShare may charge a platform/service fee.

The project discussion established:

    Platform fee is charged to Driver

This must be explicitly represented in settlement/payment logic.

Example conceptual:

    Passenger contribution
          ↓
    Cost-sharing amount

    Platform fee
          ↓
    Driver settlement deduction

The exact fee percentage/fixed amount should be configurable by Admin.

Do not hard-code business policy into random service methods.

Use configuration/policy abstractions where appropriate.

================================================================================
37. WALLET / PAYMENT MODEL
================================================================================

The application is intended to support an in-app wallet/payment flow.

Conceptual flow:

    Passenger booking
          ↓
    Payment amount calculated
          ↓
    Money held/reserved
          ↓
    Booking/trip proceeds
          ↓
    Trip completes
          ↓
    Settlement
          ↓
    Driver receives eligible amount
          ↓
    Platform fee accounted for

If booking fails or is rejected before payment is finalized:

    held amount → refund/release

Payment state must be explicit.

Potential states:

    PENDING
    HELD
    RELEASED
    REFUNDED
    FAILED

Do not confuse:

    Wallet balance
    Wallet transaction
    Payment
    Booking
    Settlement

These are different concepts.

================================================================================
38. EXTERNAL PAYMENT
================================================================================

Potential payment provider:

    MoMo
    VNPay

The project document mentions these integrations.

For MVP, external payment integration should be introduced only after the
core booking/cost/settlement model is stable.

Do not let payment integration block the development of:

- Trip creation
- Matching
- Booking
- Cost calculation

A mock/sandbox payment provider may be used during development if necessary.

================================================================================
39. DRIVER FAVORITE / WHITELIST DISCOUNT
================================================================================

A business idea discussed during development:

Drivers may have a whitelist/favorite passenger mechanism.

Example:

    Driver
      ↓
    Favorite passengers
      ↓
    Passenger A
      ↓
    Special discount

This is NOT the primary academic requirement.

Treat it as:

    Optional / secondary feature

unless explicitly promoted into MVP requirements.

Do not allow this feature to complicate the core matching/payment architecture
before the core system is stable.

================================================================================
40. TRUST SYSTEM
================================================================================

Trust is a major part of RouteShare.

Potential trust signals:

- Identity verification
- Driver license verification
- Vehicle registration verification
- Mutual ratings
- Review history
- Verified affiliations if implemented
- Platform history
- Trust score

The original concept explicitly emphasizes community-based trust indicators
appropriate to Vietnamese culture.

Do not implement discriminatory passenger filters as a substitute for trust.

The direction discussed earlier was to prefer:

    verification + rating + trust

over simplistic filters such as:

    gender
    age

unless there is a legitimate safety/legal requirement.

================================================================================
41. IDENTITY VERIFICATION
================================================================================

Driver:

- Identity verification
- Driving license
- Vehicle registration

Passenger:

- Identity verification

Matching should be restricted according to verification requirements.

Verification records should have explicit statuses.

Example:

    PENDING
    VERIFIED
    REJECTED
    EXPIRED

Admin should be able to review verification records.

Sensitive documents must NOT be unnecessarily exposed through GraphQL.

================================================================================
42. SAFETY
================================================================================

Safety features include:

- Emergency contacts
- SOS
- Live location sharing
- Trip status
- Identity verification
- Mutual ratings

SOS flow:

    User during trip
          ↓
        SOS
          ↓
    System identifies active trip
          ↓
    Obtain current location
          ↓
    Notify pre-registered emergency contacts
          ↓
    Record emergency event

The system should keep an audit trail for important safety events.

================================================================================
43. LIVE LOCATION
================================================================================

During an active trip:

    Driver
       ↓
    GPS location updates
       ↓
    Backend / realtime infrastructure
       ↓
    Authorized passengers
       ↓
    Map UI

Location access must be permission-based.

Do not expose a driver's live location to arbitrary users.

Location data is sensitive.

Retention policy should be considered.

================================================================================
44. CHAT
================================================================================

Driver and matched passenger should be able to communicate.

Chat should generally be scoped to:

    Trip / Booking relationship

rather than creating arbitrary global messaging.

Potential model:

    Trip
      ↓
    Conversation
      ↓
    Message

Only authorized participants should access the conversation.

Chat is part of the trip execution workflow.

================================================================================
45. TRIP LIFECYCLE
================================================================================

Potential trip states:

    DRAFT
    PUBLISHED
    MATCHING
    FULL
    IN_PROGRESS
    COMPLETED
    CANCELLED
    EXPIRED

The exact state machine must be finalized before implementation.

Important:

Booking state and Trip state are separate.

Example:

    Trip:
        IN_PROGRESS

    Booking:
        APPROVED

    Payment:
        HELD

Do not merge unrelated state machines.

================================================================================
46. TRIP EXECUTION
================================================================================

After booking and before trip completion:

    Driver starts trip
          ↓
    Passenger receives trip status
          ↓
    Live location enabled
          ↓
    Chat available
          ↓
    SOS available
          ↓
    Driver reaches stops
          ↓
    Passenger boards/exits
          ↓
    Trip completes

The system should preserve enough trip/segment information for settlement.

================================================================================
47. TRIP COMPLETION
================================================================================

After trip completion:

    Trip completed
         ↓
    Final travelled information
         ↓
    Final cost/settlement
         ↓
    Release/settle funds
         ↓
    Rating
         ↓
    Trust score update
         ↓
    History

Ratings should be mutual:

    Driver → Passenger
    Passenger → Driver

Do not allow arbitrary users to rate each other outside a legitimate
completed/eligible interaction.

================================================================================
48. ADMIN MODULE
================================================================================

Admin is not just CRUD.

Admin capabilities:

    Users
    Verification
    Vehicles
    Trips
    Bookings
    Reports
    Complaints
    Cost policies
    Platform fees
    Supported cities
    Operating hours
    Analytics
    Export

Admin dashboard may include:

- Total users
- Active users
- Verified drivers
- Verified passengers
- Trips
- Completed trips
- Booking success rate
- Platform revenue
- Cost-sharing volume
- Reports/incidents
- City usage
- Matching statistics

Analytics should be based on actual domain events/data rather than manually
duplicating business logic.

================================================================================
49. EVENT-DRIVEN ARCHITECTURE
================================================================================

Use events for meaningful domain/application events.

Examples:

    UserRegistered
    UserVerified
    DriverVerified
    VehicleVerified
    TripCreated
    TripPublished
    TripMatched
    BookingRequested
    BookingApproved
    BookingRejected
    PaymentHeld
    PaymentReleased
    PaymentRefunded
    TripStarted
    TripCompleted
    RatingSubmitted
    SosTriggered
    ReportCreated

Potential flow:

    BookingService
          ↓
    BookingApprovedEvent
          ↓
    Event handler
          ├── notification
          ├── analytics
          └── audit

The event itself should represent something that happened.

Do NOT create meaningless events such as:

    GetUserEvent
    FindTripEvent

for normal synchronous queries.

Queries generally remain synchronous.

================================================================================
50. EVENTBRIDGE / SQS
================================================================================

AWS EventBridge is considered for event bus responsibilities.

AWS SQS is considered for queue-based asynchronous processing.

Conceptually:

    NestJS Monolith
         │
         ├──────── synchronous business logic
         │
         └── domain/application event
                    ↓
              Event infrastructure
                    ↓
              EventBridge / SQS
                    ↓
              async consumers

Do not introduce both EventBridge and SQS everywhere without understanding
why each is needed.

Decision principle:

    EventBridge:
        event routing / integration / loosely coupled event distribution

    SQS:
        durable queue / worker processing / retry / backpressure

For internal NestJS events in the Modular Monolith, the Event Bus Abstraction
pattern has been implemented at `src/core/events/`:
- `IEventBus`: Core abstraction interface for publishing domain events.
- `InMemoryEventBusAdapter`: Default active implementation powered by `@nestjs/event-emitter`.
- `DomainEvent`: Abstract base class providing automatic `eventId` (UUID) and `occurredAt` timestamp.
- `EventsModule`: Global NestJS module providing `EVENT_BUS_TOKEN`.
- Pluggability: An `AwsEventBridgeBusAdapter` can be plugged in later without modifying business logic.
- Scope Enforcement: Domain events are strictly for asynchronous side-effects (notifications, audit, wallet). Never emit events for pure synchronous CRUD or queries.

================================================================================
51. MONOLITHIC ARCHITECTURE — WHY
================================================================================

The project is an academic capstone with a 4–5 person team.

Microservices would add:

- deployment complexity
- networking complexity
- distributed tracing
- service discovery
- data consistency challenges
- DevOps overhead
- debugging difficulty

The selected architecture is therefore:

    Modular Monolith
        +
    Event-Driven internal/external processing

This gives:

    simplicity of monolith
        +
    modularity
        +
    asynchronous processing where useful
        +
    future extraction potential

Do NOT introduce microservices simply because the project uses events.

================================================================================
52. MOBILE APPLICATION
================================================================================

Technology:

    React Native
    Expo

The mobile application serves both:

    Driver
    Passenger

Potential approach:

    Role-aware mobile application

rather than immediately creating two completely separate apps.

Main areas:

    Authentication
    Profile
    Verification
    Trip discovery
    Trip creation
    Matching
    Booking
    Cost breakdown
    Chat
    Live location
    SOS
    Rating
    Wallet
    History

The UI must be optimized for mobile.

================================================================================
53. FRONTEND GRAPHQL / APOLLO
================================================================================

Expected GraphQL client:

    Apollo Client

Conceptual:

    const GET_USERS = gql`
      query GetUsers {
        users {
          id
          username
          email
        }
      }
    `;

    useQuery(GET_USERS);

Mutations:

    const [createUser] = useMutation(CREATE_USER);

Apollo sends requests to:

    POST /graphql

The frontend knows available operations from the GraphQL schema.

GraphQL schema acts as the contract.

Do not manually duplicate backend response models if GraphQL Codegen can be
used.

================================================================================
54. ADMIN WEB APPLICATION
================================================================================

The capstone document originally suggested ReactJS.

The implementation can use the project's selected web stack, but it must
remain a separate admin frontend conceptually.

Admin web application should focus on:

    Dashboard
    User management
    Verification
    Trip monitoring
    Reports
    Policy configuration
    Analytics
    Export

Admin APIs must enforce authorization.

Do not trust frontend role checks.

Authorization must happen on the backend.

================================================================================
55. API SECURITY
================================================================================

Important rules:

- Never trust userId supplied by frontend for "my own" resources.
- Use authenticated user from JWT context.
- Enforce authorization in backend.
- Validate GraphQL inputs.
- Validate ownership.
- Validate booking/trip relationships.
- Protect sensitive verification documents.
- Protect location information.
- Do not expose internal errors.
- Do not expose secrets.
- Never commit credentials.
- Use environment variables/secrets management.
- Apply least privilege for AWS resources.

================================================================================
56. AWS INFRASTRUCTURE
================================================================================

Database:

    AWS RDS PostgreSQL

Infrastructure direction:

    Infrastructure as Code mindset for the long term.

However, initial AWS infrastructure setup may be performed manually through
AWS Console during development/learning.

The RDS architecture should use a dedicated VPC rather than relying on the
default VPC.

Conceptual network:

    Internet
       ↓
    Application / API
       ↓
    Private database subnet
       ↓
    RDS PostgreSQL

Relevant AWS concepts:

    VPC
    Subnet
    Route Table
    Internet Gateway
    NAT Gateway
    Elastic IP
    Security Group
    RDS
    IAM
    EventBridge
    SQS

Do not expose PostgreSQL publicly unless there is a compelling temporary
development requirement.

Production database should be private.

================================================================================
57. SECURITY GROUP PRINCIPLE
================================================================================

Database security should follow least privilege.

Prefer:

    Application security group
          ↓
    RDS security group
          ↓
    PostgreSQL port 5432

rather than:

    0.0.0.0/0 → 5432

Temporary broad access may be used during development if absolutely necessary,
but it should not become the final architecture.

================================================================================
58. PROJECT FOLDER STRUCTURE
================================================================================

The backend should be modular.

Conceptual example:

    src/
    ├── auth/
    │   ├── auth.resolver.ts
    │   ├── auth.service.ts
    │   ├── auth.module.ts
    │   ├── strategies/
    │   ├── guards/
    │   ├── decorators/
    │   ├── dto/
    │   └── types/
    │
    ├── users/
    │   ├── users.resolver.ts
    │   ├── users.service.ts
    │   ├── users.module.ts
    │   ├── entities/
    │   ├── dto/
    │   └── loaders/
    │
    ├── trips/
    ├── bookings/
    ├── matching/
    ├── cost-sharing/
    ├── payments/
    ├── wallet/
    ├── vehicles/
    ├── verification/
    ├── ratings/
    ├── chat/
    ├── locations/
    ├── safety/
    ├── notifications/
    ├── reports/
    ├── analytics/
    └── common/

The exact structure must follow actual project needs.

Do not create every possible folder before it is needed.

Prefer feature/module-oriented organization over one giant:

    controllers/
    services/
    repositories/
    models/

folder structure.

================================================================================
59. DOMAIN MODULES
================================================================================

Potential core modules:

    Auth
    Users
    Profiles
    Vehicles
    Verification
    Trips
    Stops
    Matching
    Bookings
    CostSharing
    Payments
    Wallet
    Settlement
    Ratings
    Trust
    Chat
    Location
    Safety
    Notifications
    Reports
    Analytics
    Admin

Not all modules need to be implemented simultaneously.

Prioritize core domain dependencies.

================================================================================
60. RECOMMENDED IMPLEMENTATION DEPENDENCY ORDER
================================================================================

The implementation should roughly progress as:

PHASE 1:
    Project foundation
    ├── NestJS
    ├── GraphQL
    ├── PostgreSQL
    ├── TypeORM
    ├── configuration
    └── validation

PHASE 2:
    Authentication
    ├── User
    ├── Profile
    ├── password hashing
    ├── Local strategy
    ├── JWT strategy
    ├── guards
    ├── roles
    └── CurrentUser decorator

PHASE 3:
    Driver / Vehicle / Verification

PHASE 4:
    Trip
    ├── Trip
    ├── Stops
    ├── Route
    └── route calculation

PHASE 5:
    Matching
    ├── route overlap
    ├── pickup recommendation
    ├── dropoff recommendation
    └── ranking

PHASE 6:
    Booking
    ├── request
    ├── approval
    ├── rejection
    └── cancellation

PHASE 7:
    Cost Sharing
    ├── segmentation
    ├── occupancy
    ├── allocation
    └── transparent breakdown

PHASE 8:
    Wallet / Payment / Settlement

PHASE 9:
    Trip Execution
    ├── chat
    ├── live location
    └── SOS

PHASE 10:
    Rating / Trust

PHASE 11:
    Admin / Analytics

PHASE 12:
    Testing
    ├── unit tests
    ├── integration tests
    ├── E2E
    └── UAT

Do not implement all modules simultaneously.

================================================================================
61. MVP PRIORITY
================================================================================

The core MVP should demonstrate the complete value chain.

Minimum meaningful end-to-end scenario:

    Driver registers
        ↓
    Driver verifies vehicle
        ↓
    Driver creates trip
        ↓
    Passenger registers
        ↓
    Passenger searches route
        ↓
    Matching engine finds route overlap
        ↓
    System recommends pickup/dropoff
        ↓
    Passenger sees cost breakdown
        ↓
    Passenger requests booking
        ↓
    Driver approves
        ↓
    Payment/hold is recorded
        ↓
    Trip starts
        ↓
    Passenger tracks driver
        ↓
    Trip completes
        ↓
    Settlement
        ↓
    Rating

This is the most important demo flow.

If time is limited, prioritize this over secondary features.

================================================================================
62. FEATURES THAT MUST NOT DISTRACT FROM MVP
================================================================================

Secondary features include:

- Advanced AI/ML
- Complex recommendation algorithms
- Sophisticated trust score
- Multiple external payment providers
- Complex wallet edge cases
- Advanced analytics
- Favorite passenger discounts
- Multiple authentication providers
- Complex notification infrastructure
- Overly sophisticated admin dashboards

Build the core journey first.

================================================================================
63. AI SCOPE
================================================================================

AI should be applied where it provides measurable value.

Primary AI/optimization area:

    Route Matching

Secondary:

    Pickup/dropoff recommendation
    Matching ranking
    Cost allocation optimization

Potential implementation progression:

    Stage 1:
        deterministic geospatial/rule-based engine

    Stage 2:
        weighted scoring

    Stage 3:
        optimization

    Stage 4:
        ML/AI enhancement if data exists

The system should be able to explain why a trip was recommended.

Avoid fake AI.

An algorithmic route-matching engine is acceptable as the initial foundation
for an AI-assisted system.

================================================================================
64. ROUTE MATCHING DATA
================================================================================

The matching system should consider route geometry rather than only:

    origin == origin
    destination == destination

Example:

Driver:

    Hanoi → Cau Giay → My Dinh → Ha Dong

Passenger:

    Cau Giay → Ha Dong

This is a strong match.

Passenger:

    Hai Ba Trung → Ha Dong

Potentially match if pickup deviation is acceptable.

Passenger:

    Long Bien → Bac Tu Liem

May be a poor match despite being in the same city.

The algorithm should account for:

- route direction
- route overlap
- pickup deviation
- dropoff deviation
- travel time
- trip departure time
- seat availability

================================================================================
65. MAP / ROUTING PROVIDER
================================================================================

Potential providers from the academic proposal:

    Google Maps Platform
    Mapbox

Responsibilities:

- Geocoding
- Reverse geocoding
- Routing
- Distance calculation
- Route geometry
- ETA

Do not tightly couple business logic to one provider.

Introduce an abstraction such as:

    RoutingProvider

so provider implementation can change later.

Conceptually:

    MatchingEngine
          ↓
    RoutingProvider
          ↓
    Google Maps / Mapbox / other provider

================================================================================
66. COST ENGINE SHOULD BE ISOLATED
================================================================================

Cost calculation is business-critical.

Do not scatter cost formulas across:

    Resolver
    BookingService
    PaymentService
    TripService

Prefer a dedicated domain/application component:

    CostSharingEngine

Example conceptual API:

    calculateTripCost(...)
    calculatePassengerCost(...)
    calculateSegmentCost(...)
    generateCostBreakdown(...)

The engine should return explainable calculation results.

Example:

    {
        passengerId,
        segments,
        distance,
        baseShare,
        platformFee,
        total
    }

Exact DTO/model should follow actual implementation.

================================================================================
67. MATCHING ENGINE SHOULD BE ISOLATED
================================================================================

Similarly:

    RouteMatchingEngine

should own route matching logic.

Do not bury the matching algorithm inside:

    TripResolver

or:

    TripService

Prefer:

    Trip
       ↓
    MatchingService
       ↓
    RouteMatchingEngine

This makes the core algorithm testable independently.

================================================================================
68. TESTING REQUIREMENTS
================================================================================

Critical business logic must have tests.

Highest priority:

    Authentication
    Authorization
    Trip state transitions
    Booking state transitions
    Route matching
    Pickup/dropoff recommendation
    Cost allocation
    Wallet/payment states
    Settlement
    Permissions
    SOS authorization

Cost-sharing tests are especially important.

Example test:

    Passenger A travels:
        A → E

    Passenger B travels:
        B → D

    Passenger C travels:
        C → E

Verify each passenger pays only according to their actual segments.

================================================================================
69. TDD / SUPERPOWERS WORKFLOW
================================================================================

The coding agent is expected to use an agentic software development workflow.

Preferred process:

    1. Understand requirement
    2. Ask/resolve ambiguity
    3. Brainstorm/design
    4. Define acceptance criteria
    5. Create implementation plan
    6. Break into small tasks
    7. Write tests
    8. Implement
    9. Run tests
    10. Review
    11. Refactor
    12. Verify
    13. Summarize changes

Superpowers is installed in the development environment and should be used
where applicable.

The agent should NOT:

    immediately generate large amounts of code

without first understanding the requested behavior.

================================================================================
70. AGENTIC AI DEVELOPMENT ROLES
================================================================================

The intended development workflow may involve:

    Human
       ↓
    Codex / Tech Lead
       ↓
    Antigravity / Gemini
       ↓
    Implementation

Conceptual responsibilities:

CODEX / TECH LEAD:
- Understand requirements
- Architecture decisions
- Planning
- Task decomposition
- Review
- Challenge implementation decisions
- Check consistency
- Check security
- Check business logic
- Verify tests
- Prevent unnecessary complexity

ANTIGRAVITY / GEMINI:
- Implement planned tasks
- Write code
- Write tests
- Debug
- Refactor
- Run verification
- Report implementation status

SUPERPOWERS:
- Structured engineering workflow
- Brainstorming
- Planning
- TDD
- Systematic debugging
- Code review
- Verification
- Agent collaboration workflows

These tools should complement each other rather than all performing the same
role.

================================================================================
71. CODING AGENT RULES
================================================================================

Before coding:

    READ THE EXISTING CODEBASE.

Do not assume the project structure.

Inspect:

    package.json
    NestJS modules
    GraphQL configuration
    database configuration
    entities
    migrations
    auth implementation
    environment configuration
    tests
    existing frontend structure

Before modifying a feature:

    Find existing implementation.

Do not create duplicate:

    service
    entity
    resolver
    DTO
    utility
    guard

if one already exists.

Prefer extending existing modules.

================================================================================
72. YAGNI / DRY / KISS
================================================================================

Follow:

    YAGNI
    DRY
    KISS

Do not introduce:

- Redis
- Kafka
- RabbitMQ
- Microservices
- Kubernetes
- Elasticsearch
- ML infrastructure
- complex event sourcing

unless a concrete requirement justifies it.

The project already has substantial complexity.

The goal is:

    SIMPLE BUT CORRECT

rather than:

    COMPLEX BUT IMPRESSIVE

================================================================================
73. EVENT SOURCING IS NOT REQUIRED
================================================================================

Event-driven architecture does NOT mean event sourcing.

We do NOT need:

    every database change = event
    event store
    rebuild aggregate from events

unless explicitly decided later.

Use normal PostgreSQL persistence.

Use events for meaningful asynchronous side effects.

================================================================================
74. DATABASE TRANSACTIONS
================================================================================

Transactions are important for operations such as:

    booking approval
    payment hold
    wallet deduction
    settlement
    seat allocation

Example:

    Approve booking
        +
    Reserve seat
        +
    Create payment hold

must be designed carefully so partial failure does not leave inconsistent
state.

The agent should explicitly consider transaction boundaries.

================================================================================
75. CONCURRENCY
================================================================================

Important concurrency cases:

    Two passengers book the last available seat simultaneously.

The system must prevent:

    availableSeats = -1

or:

    two bookings both consuming the same final seat.

Use appropriate:

- database transactions
- locking
- atomic updates
- unique constraints

where appropriate.

Do not rely only on frontend validation.

================================================================================
76. DATA OWNERSHIP / AUTHORIZATION
================================================================================

Examples:

Driver can:

    update own vehicle

but cannot:

    update another driver's vehicle.

Passenger can:

    cancel own booking

but cannot:

    cancel another passenger's booking.

Driver can:

    approve booking requests for own trip

but cannot:

    approve bookings for another driver's trip.

Passenger can:

    see live location of an authorized driver during an active booking/trip.

Admin has broader permissions.

These rules must be enforced server-side.

================================================================================
77. GRAPHQL INPUT DESIGN
================================================================================

Use explicit input objects.

Examples:

    CreateTripInput
    UpdateTripInput
    CreateTripStopInput
    SearchTripInput
    CreateBookingInput
    SignInInput
    SignUpInput
    UpdateUserInput

Avoid accepting arbitrary entity objects directly as input.

Example:

    CreateTripInput
        origin
        destination
        departureTime
        stops
        availableSeats

rather than:

    User / Trip entity directly

================================================================================
78. GRAPHQL RESPONSE DESIGN
================================================================================

For simple operations, a direct type may be sufficient.

For complex business operations, consider explicit response objects.

For example:

    Mutation:
        createBooking

may return:

    Booking

For more complex operations:

    BookingResponse
        booking
        costBreakdown
        paymentStatus
        warnings

Avoid returning only Boolean when the frontend needs meaningful state.

Boolean is acceptable for simple operations such as:

    removeUser → true/false

but not necessarily for complex workflows.

================================================================================
79. GRAPHQL ERROR HANDLING
================================================================================

The frontend should receive useful errors.

Examples:

    "Trip is no longer available"
    "Insufficient available seats"
    "Driver has not completed verification"
    "Booking request has expired"
    "You are not authorized to approve this booking"

Do not return:

    "SQL error"
    "TypeORM error"
    "Postgres constraint violation"

directly to users.

================================================================================
80. NOTIFICATIONS
================================================================================

Potential notifications:

    BookingRequested
    BookingApproved
    BookingRejected
    TripStarting
    DriverArriving
    TripCompleted
    PaymentReleased
    RefundProcessed
    SOS

Potential technology:

    Firebase Cloud Messaging

The capstone proposal mentions FCM.

Notifications should preferably be asynchronous.

Example:

    BookingApproved
         ↓
    Event
         ↓
    Notification handler
         ↓
    FCM

================================================================================
81. ADMIN ANALYTICS
================================================================================

Analytics should answer questions such as:

- How many users?
- How many verified drivers?
- How many verified passengers?
- How many trips?
- How many completed trips?
- How many bookings?
- Booking conversion rate?
- Matching success?
- Average route overlap?
- Total shared cost?
- Platform fee/revenue?
- Cancellation rate?
- Incident count?
- Usage by city?

Do not build analytics before core transactional data is correct.

================================================================================
82. PRIVACY
================================================================================

Sensitive information:

- Identity documents
- Driving licenses
- Vehicle registration
- Payment information
- Wallet information
- Live location
- Emergency contacts

must be protected.

Principles:

    least privilege
    encryption in transit
    encryption at rest
    minimal exposure
    authorization
    auditability
    retention consideration

Do not expose sensitive fields through broad GraphQL types.

================================================================================
83. PERFORMANCE
================================================================================

The system should support low-latency matching during peak commuting hours.

Potential performance risks:

    large number of trips
    route geometry comparisons
    geospatial queries
    nested GraphQL relations
    N+1 queries
    live location updates

Possible solutions:

- PostgreSQL indexes
- PostGIS if justified
- DataLoader
- pagination
- efficient route representation
- caching where justified
- asynchronous processing
- query optimization

Do NOT prematurely introduce caching infrastructure.

Measure first.

================================================================================
84. N+1 GRAPHQL PROBLEM
================================================================================

Example:

    Query 100 users

then each:

    user.posts

may produce:

    1 query for users
    +
    100 queries for posts

    = 101 queries

Use DataLoader where appropriate:

    1 query users
    +
    1 batched posts query

Do not add @ResolveField merely because it is a relation.

Use it when custom resolution/DataLoader/business logic is required.

================================================================================
85. OBSERVABILITY
================================================================================

The system should have:

- structured logs
- meaningful error logs
- request tracing where useful
- event logs
- audit logs for sensitive operations

Potential future tool:

    Sentry

Do not add observability infrastructure unnecessarily before the application
works.

================================================================================
86. GIT / DEVELOPMENT PRACTICES
================================================================================

Use small focused changes.

Preferred:

    one feature
        ↓
    implementation
        ↓
    tests
        ↓
    review
        ↓
    commit / PR

Avoid massive PRs containing unrelated features.

Commit messages should communicate intent.

Do not commit:

    .env
    secrets
    private keys
    credentials

================================================================================
87. DEFINITION OF DONE
================================================================================

A feature is NOT done simply because code compiles.

A feature is done when:

    Requirement understood
        ↓
    Design agreed
        ↓
    Implementation complete
        ↓
    Tests written
        ↓
    Tests passing
        ↓
    Authorization checked
        ↓
    Error cases handled
        ↓
    Database consistency checked
        ↓
    GraphQL schema verified
        ↓
    Frontend integration verified
        ↓
    Code reviewed
        ↓
    No unnecessary complexity

================================================================================
88. EXAMPLE END-TO-END ROUTESHARE SCENARIO
================================================================================

Driver:

    Nguyen wants to drive:

        Home → University

    Route:

        A → B → C → D → E

    Available seats:

        3

    Trip published.

Passenger 1:

    Wants:

        B → D

Passenger 2:

    Wants:

        C → E

Passenger 3:

    Wants:

        A → C

Matching engine evaluates all passengers.

It calculates:

    route overlap
    pickup proximity
    dropoff proximity
    detour
    time compatibility
    seat availability

Results are ranked.

Passenger sees:

    Trip X

    Driver:
        verified

    Route:
        A → B → C → D → E

    Recommended pickup:
        B

    Recommended dropoff:
        D

    Estimated distance:
        X km

    Estimated shared cost:
        XXX VND

    Cost breakdown:
        Segment B-C
        Segment C-D
        Platform fee if applicable

Passenger submits booking.

Driver receives:

    Booking request

Driver approves.

Payment amount is held.

Trip starts.

Driver location is shared with authorized passengers.

Passengers communicate through trip chat.

Trip completes.

Settlement is calculated.

Payment is released/refunded according to final state.

Both parties rate each other.

Trip appears in history.

================================================================================
89. IMPORTANT BUSINESS INVARIANTS
================================================================================

The following must always hold:

1. A passenger cannot book a trip that has no available seat.

2. A passenger cannot access another user's private information.

3. A driver cannot approve a booking for another driver's trip.

4. Only authorized participants can access trip live location.

5. Only eligible participants can rate each other.

6. A passenger should pay according to their eligible travelled segment,
   not unrelated route segments.

7. Driver cost sharing must not accidentally become arbitrary commercial
   transportation pricing.

8. Payment and booking states must remain consistent.

9. A rejected/failed booking must not permanently consume a seat.

10. A refunded payment must not remain available for settlement.

11. Authentication must happen before protected operations.

12. Authorization must happen after authentication.

13. Frontend role checks are not security boundaries.

14. Database constraints must protect critical invariants.

15. Sensitive identity/location/payment information must not be exposed
    unnecessarily.

================================================================================
90. WHAT THE AGENT SHOULD ASK BEFORE IMPLEMENTING
================================================================================

If a requirement is ambiguous and affects architecture or business logic,
ASK before coding.

Examples:

    "Should the driver be automatically approved?"

    "When exactly should wallet funds be held?"

    "What happens if the passenger cancels after approval?"

    "Should the driver receive the full shared cost or cost minus platform fee?"

    "What is the maximum pickup detour?"

    "Can a passenger change pickup/dropoff after booking?"

    "What happens when the trip is cancelled?"

    "What is the exact cost allocation formula?"

Do NOT silently invent business rules for high-impact financial/security
behavior.

For low-impact implementation details, choose a sensible default and document
the decision.

================================================================================
91. WHAT THE AGENT MUST NOT DO
================================================================================

DO NOT:

- Convert the backend into microservices.
- Replace GraphQL with REST without explicit approval.
- Replace NestJS without explicit approval.
- Replace React Native Expo without explicit approval.
- Introduce Kafka/RabbitMQ merely because the architecture is event-driven.
- Introduce Kubernetes merely because AWS is used.
- Add Redis without a concrete performance requirement.
- Build fake AI just to satisfy the word "AI".
- Put business logic inside GraphQL resolvers.
- Trust frontend userId for authorization.
- expose sensitive verification documents.
- create dozens of unnecessary abstractions.
- duplicate existing services/entities.
- implement payment logic without state/transaction analysis.
- implement cost sharing without tests.
- create microservices for every domain module.
- use events for every CRUD operation.
- over-engineer the MVP.

================================================================================
92. DECISION-MAKING PRINCIPLE
================================================================================

When multiple technical solutions are possible, evaluate:

    Cost
    Complexity
    Security
    Performance
    Availability
    Scalability
    Maintainability
    Team capability
    Academic value
    MVP timeline

Always explain the trade-off before making a major architectural decision.

Example:

    Option A:
        simple synchronous implementation

    Option B:
        asynchronous event-driven implementation

Then evaluate:

    Why A?
    Why B?
    Cost?
    Complexity?
    Failure modes?
    Scalability?
    Is it justified for RouteShare?

Do not choose technology because it is fashionable.

================================================================================
93. ACADEMIC SCOPE
================================================================================

The capstone project has seven major work packages:

WP1:
    Literature Review
    - carpooling models
    - route matching
    - cost allocation

WP2:
    Requirement Analysis
    - Vietnamese commuting patterns
    - safety requirements

WP3:
    System Design
    - architecture
    - database schema
    - API
    - route matching
    - cost sharing

WP4:
    Mobile Application
    - trip creation
    - search
    - booking
    - chat

WP5:
    Admin + AI Matching
    - admin application
    - identity verification
    - route matching
    - cost-sharing engine

WP6:
    Safety + Analytics
    - verification
    - SOS
    - rating
    - analytics

WP7:
    Testing + Documentation
    - system testing
    - UAT
    - thesis
    - technical documentation
    - demo

================================================================================
94. ACADEMIC DEMONSTRATION PRIORITY
================================================================================

The final demonstration should clearly prove:

    1. Driver can create a route.
    2. Driver can define multiple stops.
    3. Passenger can request a journey.
    4. System finds overlapping route.
    5. System recommends pickup/dropoff.
    6. System calculates transparent cost.
    7. Driver approves booking.
    8. Payment/hold state is recorded.
    9. Trip can be executed.
    10. Location can be shared.
    11. Trip completes.
    12. Settlement occurs.
    13. Both users can rate each other.
    14. Admin can monitor/manage the platform.

The demo should show the complete business loop rather than many isolated CRUD
screens.

================================================================================
95. CURRENT TECHNOLOGY DECISION SUMMARY
================================================================================

FINAL CURRENT STACK:

    Backend:
        NestJS

    API:
        GraphQL

    GraphQL approach:
        Code-First

    ORM:
        TypeORM

    Database:
        PostgreSQL

    Database hosting:
        AWS RDS PostgreSQL

    Mobile:
        React Native + Expo

    Architecture:
        Modular Monolith + Event-Driven

    Cloud:
        AWS

    Event bus:
        AWS EventBridge where appropriate

    Queue:
        AWS SQS where queue semantics are required

    Authentication:
        Mobile: Clerk (@clerk/clerk-expo + expo-secure-store: Google OAuth, Phone SMS OTP, Email OTP)
        Backend: JWT + Passport (Clerk JWT token verification / Hybrid User Sync with PostgreSQL)

    Authorization:
        NestJS Guards + RolesGuard

    GraphQL client:
        Apollo Client

    Mapping/routing:
        Google Maps Platform or Mapbox abstraction

    Notifications:
        Firebase Cloud Messaging

    Payment candidates:
        MoMo / VNPay

    Containerization:
        Docker

    AI:
        Route matching / optimization / recommendation engine

================================================================================
96. FINAL ARCHITECTURAL PICTURE
================================================================================

                         ROUTESHARE
                             │
          ┌──────────────────┴──────────────────┐
          │                                     │
      MOBILE APP                           ADMIN WEB
   React Native Expo                         Admin
          │                                     │
          └──────────────────┬──────────────────┘
                             │
                         GraphQL
                       POST /graphql
                             │
                             ▼
                 ┌─────────────────────┐
                 │     NestJS Backend   │
                 │   Modular Monolith   │
                 └─────────────────────┘
                             │
          ┌──────────────────┼─────────────────────┐
          │                  │                     │
          ▼                  ▼                     ▼
       Auth              Trip/Booking          Matching
       Users             Cost/Payment          Engine
       Vehicle           Wallet/Settlement     Route Engine
       Verification      Rating/Trust
                             │
                             ▼
                       PostgreSQL
                         AWS RDS
                             │
                             │
                    ┌────────┴─────────┐
                    ▼                  ▼
               EventBridge             SQS
                    │                  │
                    ├──── Notifications
                    ├──── Analytics
                    ├──── Audit
                    └──── Async processing

External services:

    Maps / Routing
    FCM
    MoMo / VNPay
    Identity verification services if selected


================================================================================
97. DEVELOPMENT PRINCIPLE
================================================================================

RouteShare should be developed as a real software product, not as a collection
of disconnected academic CRUD features.

The most important architectural goal is:

    SIMPLE CORE
        +
    CLEAR DOMAIN
        +
    STRONG BUSINESS RULES
        +
    TESTABLE MATCHING/COST ENGINE
        +
    SECURE AUTHORIZATION
        +
    EVENT-DRIVEN SIDE EFFECTS
        +
    GOOD USER EXPERIENCE

The most important business goal is:

    Connect people already traveling along overlapping routes
    and allow them to share travel cost fairly and transparently.

The most important technical challenge is:

    Route matching + stop-based segment modeling + fair cost allocation.

The most important trust challenge is:

    Enable strangers to share private vehicles safely.

The most important engineering constraint is:

    Do not over-engineer the project beyond what a 4–5 person capstone team
    can reliably build, test, deploy, and demonstrate.

================================================================================
98. AGENT INITIALIZATION INSTRUCTION
================================================================================

When starting work on RouteShare:

STEP 1:
    Inspect the repository.

STEP 2:
    Understand the current implementation.

STEP 3:
    Identify what has already been implemented.

STEP 4:
    Compare current implementation with this project context.

STEP 5:
    Identify inconsistencies.

STEP 6:
    DO NOT automatically rewrite existing code.

STEP 7:
    Ask for clarification when a business rule is ambiguous.

STEP 8:
    For a new feature:
        - define requirement
        - define acceptance criteria
        - design
        - plan
        - implement
        - test
        - review
        - verify

STEP 9:
    Keep changes focused.

STEP 10:
    At the end of every task, report:

        - What changed
        - Why it changed
        - Files changed
        - Tests added
        - Tests executed
        - Test results
        - Known limitations
        - Any architectural decisions
        - Any unresolved questions

================================================================================
99. FIRST TASK FOR THE AGENT
================================================================================

DO NOT immediately start implementing features.

First perform a repository audit.

Analyze:

    1. Current folder structure
    2. Backend architecture
    3. GraphQL schema
    4. NestJS modules
    5. Entities
    6. DTO/Input types
    7. Authentication
    8. Authorization
    9. Database configuration
    10. Existing migrations
    11. Existing tests
    12. Frontend structure
    13. Apollo configuration
    14. Environment configuration
    15. Existing infrastructure
    16. Existing RouteShare business logic

Then produce:

    A. Current Architecture Summary
    B. Current Implementation Status
    C. Completed Features
    D. Missing Features
    E. Technical Debt
    F. Architectural Risks
    G. Business Logic Risks
    H. Recommended Next Milestone
    I. Proposed Implementation Plan

Do not modify code during this initial audit unless explicitly requested.

================================================================================
END OF ROUTESHARE MASTER PROJECT CONTEXT
================================================================================
