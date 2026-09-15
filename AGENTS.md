# RouteShare — AI Pair Programming & Architecture Rules

This workspace belongs to the **RouteShare** project.
All AI agents working in this repository MUST strictly follow these rules:

## 1. Master Context Reference & Living Document Policy
- **Primary Source of Truth**: Before making any architectural, database, API, business-logic, or implementation decisions, you MUST consult [ROUTESHARE_MASTER_CONTEXT.md](./ROUTESHARE_MASTER_CONTEXT.md).
- **Living Document Update Rule**: If the user modifies, updates, adds, or changes any flow, business rule, formula, or architectural decision, the agent MUST explicitly confirm the change with the user and **immediately update** [ROUTESHARE_MASTER_CONTEXT.md](./ROUTESHARE_MASTER_CONTEXT.md) to keep it up to date.

## 2. Core Business Principles (Non-Negotiable)
- **NOT a Ride-Hailing Clone**: RouteShare is NOT Grab, Uber, or Xanh SM. It is a cost-sharing platform for private vehicle owners traveling on existing planned trips with empty seats.
- **Stop-Based Overlap**: Matching is based on overlapping route segments and stops.
- **Fair Segment Cost Allocation**: Passengers only pay their proportional share for the exact route segments they travel.
- **Platform Fee**: Platform fee is charged to the Driver during settlement deduction.

## 3. Architectural Invariants
- **Modular Monolith**: The backend is a Modular Monolith built with NestJS + GraphQL (Code-First) + TypeORM + PostgreSQL (AWS RDS).
- **NO Microservices**: Do NOT split the backend into independent microservices.
- **GraphQL Layering**:
  - Resolvers ONLY handle request translation, context extraction, and calling services.
  - Business logic MUST live in Services or dedicated Domain Engines (`CostSharingEngine`, `RouteMatchingEngine`).
- **Security & Authorization**:
  - Never trust client-supplied `userId` for user-owned mutations/queries; always derive user from `@CurrentUser()` via JWT context.
  - Authentication (Passport JWT) must precede Authorization (RolesGuard).
- **Concurrency & Invariants**:
  - Seat reservations and booking approvals MUST use database transactions/locking to prevent overselling (`availableSeats < 0`).
  - Booking status and Payment/Wallet status MUST be tracked in distinct state machines.

## 4. Engineering Discipline
- Follow **YAGNI**, **DRY**, **KISS**. Do not prematurely introduce Redis, Kafka, Kubernetes, or microservices.
- Follow **TDD / Test Verification**: Unit tests are required for matching logic, cost allocation, state transitions, and authorization guards before declaring a task done.
