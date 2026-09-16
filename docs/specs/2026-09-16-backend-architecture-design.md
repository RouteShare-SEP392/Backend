# RouteShare — Backend Architecture Design Document

- **Status**: Approved by Tech Lead & Product Owner
- **Date**: 2026-09-16
- **Authors**: RouteShare Architecture Team
- **Milestone Target**: Phase 1 — Backend Foundation, Auth & Infrastructure

---

## 1. Executive Summary & Core Decisions

Following the architectural brainstorming and evaluation phase, the following core technical decisions have been solidified for the RouteShare Backend:

1. **Architecture Pattern**: **Modular Monolith + In-Process Event-Driven Architecture**.
   - Single deployable NestJS application.
   - Strictly encapsulated domain modules.
   - Domain events for asynchronous side-effects (notifications, audit, analytics).
2. **API Framework**: **GraphQL Code-First** (`@nestjs/graphql` with Apollo/Mercurius driver).
   - Generates `schema.gql` automatically as the single source of truth for the mobile application.
   - Zero business logic inside resolvers.
3. **ORM & Database Modeling**: **TypeORM (Code-First) + PostgreSQL RDS (with PostGIS)**.
   - Chosen over Prisma due to first-class native PostGIS geometry support (`@Column("geometry", { spatialFeatureType: "Point", srid: 4326 })`), essential for spatial indexing and route overlap calculations.
   - Schema evolution handled strictly via TypeORM Migrations (`synchronize: false` in production).
4. **Payment & Wallet MVP Strategy**:
   - Internal Mock Wallet / Sandbox Balance engine first to stabilize the financial state machine (Held -> Settle / Refund) before integrating external payment providers (MoMo / VNPay).
5. **Event Infrastructure**:
   - `IEventPublisher` abstraction pattern.
   - Local: In-memory `@nestjs/event-emitter`.
   - Cloud migration ready: Pluggable AWS SQS / EventBridge adapter.

---

## 2. System Layering & Component Architecture

```
[ Mobile App (React Native Expo) / Admin Web ]
                      │
                      │  POST /graphql (JWT Auth Bearer)
                      ▼
┌─────────────────────────────────────────────────────────────┐
│ 1. GRAPHQL API LAYER (Resolvers & DTOs)                      │
│    - GqlJwtGuard, RolesGuard, @CurrentUser() decorator      │
│    - Global ValidationPipe (whitelist: true)                │
│    - Resolvers: Delegation ONLY, zero business logic        │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ 2. APPLICATION SERVICE LAYER (Use Cases)                    │
│    - Orchestration, Transaction boundaries, Data mapping    │
│    - Pessimistic write locking on seat allocation           │
└──────────────┬───────────────────────────────┬──────────────┘
               │                               │
               ▼ (Synchronous calls)           ▼ (Asynchronous domain events)
┌───────────────────────────────┐ ┌───────────────────────────┐
│ 3. DOMAIN ENGINES (Isolated)  │ │ 4. EVENT-DRIVEN SUBSYSTEM │
│    - RouteMatchingEngine:     │ │    - IEventPublisher      │
│      Geospatial route overlap │ │    - InMemoryEventBus     │
│      Pickup/dropoff detour    │ │    - Event Handlers:      │
│    - CostSharingEngine:       │ │      * Notification (FCM) │
│      Segment-based allocation │ │      * Wallet Settlement  │
│      Mathematical purity      │ │      * Audit & Logging    │
└──────────────┬────────────────┘ └───────────────────────────┘
               │
               ▼
┌─────────────────────────────────────────────────────────────┐
│ 5. PERSISTENCE & DATA ACCESS LAYER                          │
│    - TypeORM Repositories & Entities                        │
│    - PostgreSQL + PostGIS (Spatial Indexing GiST)           │
└─────────────────────────────────────────────────────────────┘
```

---

## 3. Module Boundaries & Directory Structure

```
Backend/src/
├── core/                           # Singleton core infrastructure
│   ├── config/                     # Joi/Zod environment validation
│   ├── database/                   # TypeORM configuration & PostGIS dataSource
│   ├── event-bus/                  # IEventPublisher interface & implementations
│   └── logging/                    # Pino structured logger configuration
│
├── common/                         # Shared cross-cutting concerns
│   ├── decorators/                 # @CurrentUser(), @Roles(), @Public()
│   ├── guards/                     # GqlJwtGuard, RolesGuard
│   ├── filters/                    # Global GqlExceptionFilter (Error masking)
│   ├── interceptors/               # LoggingInterceptor, TransformInterceptor
│   └── scalars/                    # GeoJSON, DateTime scalar types
│
├── modules/
│   ├── auth/                       # Passport Local + JWT strategies, auth.resolver
│   ├── users/                      # User, Profile entities & services
│   ├── vehicles/                   # Driver vehicle models, seat capacity
│   ├── verification/               # Identity verification records (CCCD, PII)
│   ├── trips/                      # Trip & TripStop entities (ordered sequences)
│   ├── matching/                   # RouteMatchingEngine (Detour & Overlap scoring)
│   ├── bookings/                   # Booking state machine & Pessimistic seat lock
│   ├── cost-sharing/               # CostSharingEngine (Segment-based fair pricing)
│   ├── payments/                   # Wallet, Payment, Settlement entities & state machines
│   ├── tracking/                   # WebSocket Gateway for live location
│   ├── chat/                       # Real-time trip chat messaging
│   ├── safety/                     # SOS triggers, Emergency Contacts
│   ├── ratings/                    # Mutual ratings & Trust score updates
│   └── admin/                      # Platform administration & analytics
│
├── app.module.ts                   # Root NestJS module aggregating feature modules
└── main.ts                         # Application bootstrap with global pipes & filters
```

---

## 4. Concurrency, Invariants & State Machine Separation

### 4.1 State Machine Invariants
State machines are decoupled into separate fields and entities to prevent corrupted business states:
- **TripStatus**: `DRAFT` ➔ `PUBLISHED` ➔ `IN_PROGRESS` ➔ `COMPLETED` / `CANCELLED`
- **BookingStatus**: `PENDING` ➔ `APPROVED` / `REJECTED` ➔ `CANCELLED` ➔ `COMPLETED`
- **PaymentStatus**: `PENDING` ➔ `HELD` ➔ `RELEASED` / `REFUNDED`

### 4.2 Concurrency & Seat Locking Strategy
- When a driver approves a booking or an instant-booking is processed:
  1. Open a TypeORM `EntityManager.transaction`.
  2. Perform a `SELECT ... FOR UPDATE` (Pessimistic Write Lock) on the `Trip` and its related `TripStop` segments.
  3. Validate that seat occupancy across the requested boarding-to-alighting segment does not exceed `maxCapacity`.
  4. Deduct available seats and create the `Booking` record atomically.
  5. If seats are exhausted, roll back cleanly and return a structured business exception.

---

## 5. Geospatial & PostGIS Strategy for Route Matching

1. **Geometry Representation**:
   - `Trip.routeGeometry`: `geometry(LineString, 4326)` representing the road path polyline.
   - `TripStop.location`: `geometry(Point, 4326)` with a spatial index (`GiST`).
2. **Matching Queries**:
   - Proximity filtering: `ST_DWithin(trip.routeGeometry, :passengerPoint, :toleranceMeters)`
   - Sequence verification: `ST_LineLocatePoint(routeGeometry, pickupPoint) < ST_LineLocatePoint(routeGeometry, dropoffPoint)` ensuring passenger travels in the same direction.

---

## 6. Implementation Milestones

- **Milestone 1**: Foundation, Environment Validation, TypeORM PostGIS Connection & Auth Module.
- **Milestone 2**: Vehicle & Driver Verification.
- **Milestone 3**: Trip Management with Stop Sequencing & Route Geometry.
- **Milestone 4**: RouteMatchingEngine & AI Detour Recommendation.
- **Milestone 5**: Booking Lifecycle, Concurrency Locking & CostSharingEngine.
- **Milestone 6**: Internal Mock Wallet, Ký quỹ (Hold) & Quyết toán (Settlement).
- **Milestone 7**: Tracking, Chat & Safety (SOS).
- **Milestone 8**: Rating, Admin Panel & Cloud Preparation.
