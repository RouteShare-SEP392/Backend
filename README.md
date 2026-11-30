# RouteShare Backend

RouteShare lets drivers share spare seats on trips they already plan to take. Passengers can book part of a route, so the backend matches pickup and dropoff points to the published itinerary and checks capacity over the requested interval.

## System design

The API is a **NestJS modular monolith** with a **code-first GraphQL** schema. Resolvers handle the API boundary and delegate booking, trip, and notification workflows to domain services. **TypeORM and PostgreSQL** hold authoritative state, **PostGIS** handles spatial queries, and **Redis and BullMQ** support time-sensitive work and asynchronous delivery.

```text
Mobile app ── GraphQL + JWT ──> NestJS resolvers ──> Domain services
                                                     │
                                                     ▼
                                         PostgreSQL / PostGIS
                                           Inbox + push outbox
                                                     │
                                                     ▼
                                         Redis / BullMQ ──> FCM
```

## Route matching and seat contention

A one-seat trip from A through B to C can carry one passenger from A to B and another from B to C. An A-to-C request needs availability across both intervals.

PostGIS uses `ST_DWithin` to find nearby saved route geometry and projects candidate points onto the route. Matching checks the order of pickup and dropoff, the estimated pickup window, and capacity across the requested interval. Keeping alternative pickup and dropoff positions through the capacity check matters on routes that pass near the same point more than once.

Search results show availability at query time. On confirmation, the booking service takes a **pessimistic write lock on the trip** and rechecks overlapping capacity inside the transaction. Confirmed bookings reserve seats. Pending requests can compete for the same seat until one is confirmed, at which point requests that can no longer fit are rejected.

## Idempotency and asynchronous delivery

- **Booking creation** uses a passenger-scoped `clientRequestId`. An identical retry returns the existing booking. Reusing the key for a different request fails, so a lost response can be retried without creating a second booking.
- **Booking and trip notifications** use a transactional inbox and push outbox. The state change and its notification records commit together. BullMQ processes push work after commit with bounded retries and exponential backoff. The inbox remains available independently of push delivery.
- **Authorization** uses NestJS Passport JWT guards. Ownership comes from the verified identity, with resource-level checks for actions such as driver approval and access to live trip location.

## Product and reporting references

- [Feature inventory, evidence map and diagrams](docs/feature-and-diagram-guide.md)
- [Business flows and edge cases](docs/business-flows-and-edge-cases.md)
- [PostgreSQL ERD in DBML](docs/database-schema.dbml) and [migration reference](docs/database-schema-and-upgrade.md)
- [Server-owned settings](docs/system-settings-catalog.md)

## Local development

Use a PostgreSQL database with PostGIS and a Redis instance. Copy `.env.example` to `.env` and configure the database, JWT, and any providers you need. Redis defaults to localhost on port 6379.

```sh
npm ci
npm run migration:run
npm run start:dev
```

See the [deployment guide](deploy/README.md) for container builds and the AWS deployment flow.
