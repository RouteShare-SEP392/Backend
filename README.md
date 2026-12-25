# RouteShare Backend

**Can two passengers book the last seat on the same trip?** Yes, if one gets out before the other gets in. A single counter on the trip cannot express that rule.

RouteShare lets drivers publish journeys they already intend to make. Passengers share costs over the portion they travel. This NestJS service finds compatible passages, protects seat inventory under concurrent writes, and records what happened when the journey differs from the plan.

[Run locally](#run-locally) · [Matching](#finding-a-passage) · [Capacity](#the-last-seat) · [Redis](#what-belongs-in-redis) · [Settlement](#from-estimate-to-receipt) · [Verification](#verify-the-invariants)

## System boundaries

```mermaid
flowchart LR
  Mobile[Mobile] --> API[GraphQL and JWT]
  Admin[Admin Web] --> API
  API --> Services[NestJS domain services]
  Services --> DB[(PostgreSQL and PostGIS)]
  Services --> Redis[(Redis)]
  Services --> Maps[Goong]
  Services --> AI[Private FastAPI interpreter]
  DB -->|Committed outbox rows| Dispatch[Dispatcher]
  Dispatch --> Queue[BullMQ on Redis]
  Queue --> Worker[Delivery worker]
  Worker --> Push[Push provider]
  Worker -->|Attempt outcome| DB
```

The API is a **modular monolith**. Trips owns the published route and schedule. Bookings owns reservations and journey actions. Wallets owns money movements. Notifications owns inbox and delivery records. This keeps a trip lock, a capacity check and a booking write inside one database transaction. The language interpreter runs separately because it has a different runtime and failure budget.

| Engineering decision | Where to inspect it | Consequence |
| --- | --- | --- |
| Code-first GraphQL | [App module](src/app.module.ts) and [generated schema](src/schema.gql) | DTOs define the contract. Regenerate and review schema changes alongside client documents. |
| Thin resolvers and application services | [Booking commands](src/modules/bookings/services/booking-command.service.ts) | Identity, domain checks and write orchestration stay outside UI code. |
| Pure domain engines | [Schedule](src/modules/trips/engines/trip-schedule.engine.ts) and [capacity](src/modules/bookings/engines/seat-capacity.engine.ts) | Edge cases can be exercised without a database or map provider. |
| Transactional writer | [Booking writer](src/modules/bookings/services/booking-writer.service.ts) | Concurrent decisions on one trip serialize at the database. |
| Transactional outbox | [Push delivery](src/modules/notifications/services/notification-push-outbox.service.ts) | A committed notification survives the gap between database commit and queue submission. |

## Run locally

Use Node.js 22, npm, a dedicated PostgreSQL database with PostGIS available, and Redis. Run these commands from the repository root. Copy the example only on first setup.

```sh
npm ci
cp .env.example .env
docker compose -f docker-compose.redis.yml up -d redis
```

The Compose file starts Redis only. Skip that step if you already have a local Redis service. Set the following values before running migrations.

| Configuration | Local setup |
| --- | --- |
| Database | Set `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD` and `DB_DATABASE`. Check the target database before applying migrations. Keep `DB_SYNCHRONIZE=false`. |
| Authentication | Supply a private, randomly generated `JWT_SECRET` that passes [startup validation](src/core/config/env.validation.ts). Never share a production signing key with development. |
| Queue and temporary state | `REDIS_HOST` and `REDIS_PORT` default to `localhost` and `6379`. |
| Routing | Configure `GOONG_API_KEY` for provider-backed routes. Keep server credentials separate from public map tile keys. |
| Conversational assistance | Enable `ASSISTANT_CHAT_ENABLED` only with a reachable `ASSISTANT_INTERPRETER_URL` and matching `ASSISTANT_INTERNAL_SECRET`. See the [interpreter guide](https://github.com/RouteShare-SEP392/AI-assistant). |

```sh
npm run migration:run
npm run start:dev
```

From a second terminal, check the default port with `curl -fsS http://localhost:3000/health/ready`. [Readiness](src/core/health/readiness.controller.ts) checks a database query and a Redis ping. The GraphQL endpoint is `http://localhost:3000/graphql`. A green readiness check says nothing about a specific provider key, push token or device.

## Finding a passage

Imagine a driver who passes the same intersection twice. The closest point to the passenger may be on the return leg, after the requested destination. Another nearby stop may be reachable ten minutes later. A useful result has to identify **which visit** to a place the passenger can book.

```text
Passenger   requested origin ··· P ━━━━━━━━━━ Q ··· requested destination
Driver      start ────────────── P ━━━━━━━━━━ Q ──────────────── finish
                                 pickup       dropoff
```

1. **Prune in SQL.** PostGIS uses proximity predicates such as `ST_DWithin` on saved route geography. This limits spatial work before expensive access estimates. Published status, time, vehicle and seat criteria narrow the search.
2. **Build ordered candidates.** A stop-based trip uses eligible published stops. Along-route matching represents a point by leg and fractional position. On a loop, two nearby projections can have very different positions. [Position queries](src/modules/trips/services/search/trip-route-position-query.ts) use a route hint to distinguish passages.
3. **Check the whole interval.** Pickup must precede dropoff. Preserve alternatives through the seat check. A full leg can invalidate one pair while leaving another usable on the same trip.
4. **Compare access at both ends.** The [pair scorer](src/modules/trips/services/search/walking-pairs.ts) adds access distance to pickup and onward distance from dropoff. An endpoint inside the proximity threshold contributes zero. An unavailable required estimate gets an infinite score, so a missing path cannot win by appearing free.
5. **Return options by trip.** The [search service](src/modules/trips/services/search/trip-search.service.ts) assembles eligible alternatives. The passenger can compare pickup times and prices without mistaking three boarding choices for three cars.

**Time belongs to the selected passage.** A 23:55 departure can serve a 00:10 pickup on the next Vietnam calendar day. Search and manual approval use the planned pickup deadline. For a scheduled stop, pickup uses departure and dropoff uses arrival. A trip that has already started closes to new requests.

### Bounding map-provider work

Suppose three pickup options share one dropoff. There are six access-leg references, but only four distinct directed paths when all three pickup paths differ. The [access routing service](src/modules/maps/services/walking.service.ts) shares pending work within a session and coalesces matching in-flight requests in the process. Successful paths can be reused across search and preview. This example counts candidate paths, not billable units or a guaranteed number of network calls.

| Limit in [matching configuration](src/core/route-matching.config.ts) | Engineering purpose |
| --- | --- |
| 48 access requests, concurrency 6 | Bound fan-out in one routing session. |
| 3,500 ms session budget, 1,800 ms per call | A queued request checks the remaining budget before it starts. These limits do not define a whole-API latency guarantee. |
| 256 paths for up to 300 seconds | Bound process memory and reuse recent access geometry. Separate API processes can still make duplicate calls. |

The current access estimator requests Goong's `bike` profile and converts distance to time at 75 m/min. A pedestrian may encounter gates, crossings or shortcuts absent from that route. Treat this as an estimate. The search radius constrains spatial proximity, so a road detour can be longer. The bounded candidate set also limits any claim of global optimality.

Business controls and engineering limits have different owners. Consult the [settings catalog](docs/system-settings-catalog.md) before changing policy and the [matching report](docs/route-matching-report.md) for the algorithm and its assumptions.

### Publishing five stops without routing six times

A driver adds five stops between an origin and destination. Seven ordered locations define six legs. On a cold cache, [computeOrderedLegs](src/modules/maps/services/routing.service.ts) submits the ordered itinerary in one Directions request and validates the returned leg count, distances, durations and step geometry. An incomplete response cannot supply a reliable schedule.

The ordered coordinates form part of the cache key. Adding a new stop changes that key and can cause another request. Returning to the previous order can reuse its cached result. This optimization saves work for **one complete revision at a time**. It cannot make a sequence of distinct edits free.

The [schedule engine](src/modules/trips/engines/trip-schedule.engine.ts) adds each leg's travel seconds to the previous departure. A chosen departure must follow arrival and respect the wait limit. With no wait, arrival and departure coincide. The owner-facing [template projection](src/modules/trips/utils/recurring-template-view.ts) joins saved times to places by sequence, so a rounded summary duration never determines the displayed arrival.

## The last seat

Consider two offered seats on a route with three legs. Each existing booking uses one seat.

| Occupancy | A → B | B → C | C → D |
| --- | ---: | ---: | ---: |
| Passenger 1, A → C | 1 | 1 | 0 |
| Passenger 2, B → D | 0 | 1 | 1 |
| Available | 1 | 0 | 1 |

A new A → D request fails even though there is space at both endpoints. A → B and C → D remain possible. The same reasoning applies to partial legs.

The [seat engine](src/modules/bookings/engines/seat-capacity.engine.ts) splits the requested interval into leg spans, clips existing reservations to each span and sorts occupancy events. Negative deltas precede positive deltas at equal positions. This implements half-open intervals such as `[0.1, 0.5)` and `[0.5, 0.9)`, allowing a seat to change hands at the boundary. Fractions use a scale of one billion for comparison. Sorting *k* overlapping intervals on one leg costs O(k log k) after the scan.

### Two confirmations arrive together

```mermaid
sequenceDiagram
  participant A as Request A
  participant DB as PostgreSQL
  participant B as Request B
  A->>DB: Lock trip and read occupancy
  B->>DB: Request the same trip lock
  A->>DB: Confirm and commit
  DB-->>B: Grant lock after A commits
  B->>DB: Recheck booking state and capacity
  DB-->>B: Reject stale or unavailable interval
```

Only confirmed bookings reserve inventory. A manual pending request can coexist with another request for the same seat. When confirmation removes the last available seat, [pending capacity handling](src/modules/bookings/services/pending-capacity.service.ts) rejects requests that no longer fit. Non-overlapping requests stay eligible. The trade-off is contention on a popular trip, even for some disjoint requests.

A lost response is a different problem. Booking creation scopes `clientRequestId` to the authenticated passenger. An identical retry can recover the existing booking. Reusing the key with different input is a conflict. The lock protects inventory across competing requests. The key protects one logical request across retries.

## What belongs in Redis?

Ask what would happen if a key disappeared. A route can be recomputed. A missing boarding challenge requires a controlled reissue. A missing reservation would oversell a seat. This distinction drives the storage choices.

| Use case | Mechanism | Failure behavior |
| --- | --- | --- |
| [Driver route geometry](src/modules/maps/services/routing.service.ts) | Cache-aside with a 24-hour TTL for computed routes and route legs | Cache misses can require another provider call. Cached geometry grants no seats. |
| [Boarding challenge](src/modules/bookings/services/boarding-code.service.ts) | Booking-scoped code and atomic Lua checks. Five failed attempts trigger a five-minute window. | Strict Redis errors block verification. An authorized passenger can obtain a new challenge after key loss. |
| [Assistant session](src/modules/assistant/services/assistant-session.service.ts) | Expiring session, message fingerprint, claim token and deadline | A stale worker cannot overwrite a newer turn. Durable bookings survive session expiry. |
| [Live position](src/modules/trips/services/active/trip-position.service.ts) | Strict reads and writes for transient trip position | A missing or stale fix cannot prove boarding, absence or completion. |
| BullMQ | Delayed lifecycle work and push delivery | Investigate queue health and persisted pending work before retrying. Provider acceptance and device delivery are separate events. |

The [Redis wrapper](src/core/redis/redis.service.ts) supports process-local fallback for some operations. Strict operations require Redis. Local fallback cannot coordinate replicas, and readiness can fail even if a cached screen still responds.

**Why Lua for boarding?** A separate read, comparison and increment could let concurrent guesses observe the same remaining allowance. A script checks the counter and updates it atomically. The database still records the authoritative boarding event. Redis atomicity does not extend across a PostgreSQL commit.

### The crash between commit and push

A worker may be unavailable immediately after a booking changes. Writing the inbox row and push intent in the same transaction as the business change gives a dispatcher durable work to recover. [Push processing](src/modules/notifications/services/notification-push-outbox.service.ts) tracks device attempts and retry outcomes. A user can read an inbox entry even if their phone never receives a push.

The [dispatcher](src/modules/notifications/services/notification-push-dispatcher.service.ts) scans pending work and expired leases using PostgreSQL's **FOR UPDATE SKIP LOCKED**. A short dispatch window limits immediate duplicate submissions. The worker acquires a separate lease with a unique fencing token. A late worker must still own that token to record its outcome. Database locks are released before external network calls.

If a provider accepts a message and the worker crashes before recording success, another attempt may occur. Fencing protects the database from stale updates. It cannot promise exactly-once delivery on someone else's network.

When troubleshooting, distinguish four observations in order: committed booking, inbox row, outbox attempt, provider response. A delayed push alone is insufficient reason to replay a booking mutation.

## From estimate to receipt

A booking can be confirmed before anyone boards. A fare can be final before collection. A payment hold can reduce available balance before settlement. Keeping these states distinct makes a receipt explainable.

**Worked example.** For an ordinary trip at 3,000 VND/km, two passengers share the first 2 km and only the second travels the next 1 km. The shared base is 6,000 VND on the first interval and 3,000 VND on the next. Passenger one owes 3,000 VND of base cost and passenger two owes 6,000 VND. The driver is excluded from the divisor. This example omits fees, discounts and exceptional exits.

- The [estimate](src/modules/bookings/engines/estimated-fare.engine.ts) helps a passenger review the proposed booking. Actual occupancy can change.
- [Journey accounting](src/modules/bookings/engines/journey-fare.engine.ts) uses recorded events. Empty intervals add no ordinary passenger charge. A consented early exit can retain an obligation over the remaining booked interval.
- [Finalization](src/modules/bookings/engines/finalized-fare.engine.ts) applies the relevant policy. For whole-VND bookings, sum the rounded components. A pickup surcharge applies once per boarded booking. Preserve historical policies when reconciling older receipts.
- [Driver receipt totals](src/modules/bookings/engines/driver-receipt-totals.ts) distinguish confirmed collections from fees. A wallet hold, its release and the amount used must remain distinguishable in an investigation.

## Recurring schedules and delayed work

A template describes intent across weekdays. A published occurrence is a dated trip with its own driver, vehicle, price and bookings. Keeping these records distinct prevents an edit to next week's schedule from silently rewriting a passenger's accepted journey.

The [recurring service](src/modules/trips/services/recurring/recurring-trips.service.ts) previews eligible dates and checks the selected batch again at publication. A weekday contributes one nearest eligible date in Vietnam time. If the same weekday is today but the departure lead time has elapsed, the next occurrence belongs to the following week. A vehicle conflict on a selected date should surface for review rather than silently moving the trip.

The [recurring work outbox](src/modules/trips/services/recurring/recurring-work-outbox.service.ts) separates durable background intent from queue execution. For operational diagnosis, distinguish a saved template, a queued generation task, a published occurrence and a confirmed passenger booking. Each answers a different question.

## Authorization across time

NestJS Passport verifies a JWT before protected operations derive the actor's identity. A valid token alone cannot establish ownership of a trip, a right to inspect a document or continued access to live coordinates.

For example, an owner driver and a confirmed passenger can have different views of the same active trip. After alighting, a passenger can still inspect historical booking evidence but loses live tracking access. Recheck the current booking relationship when serving sensitive reads. A Redis position key can outlive the user's permission to see it.

The [assistant conversation service](src/modules/assistant/services/assistant-conversation.service.ts) follows the same boundary. Interpretation proposes an intent. NestJS controls consent, owner-scoped reads and durable writes. A model-generated identifier cannot confer permission.

## Verify the invariants

Run focused checks from the repository root. Use an isolated local database for integration tests that write records.

```sh
npm run build
npm test -- --runInBand seat-capacity.engine trip-search.service walking.service
npm test -- --runInBand boarding-code.service booking-command.service notification-push-outbox.service
```

| Regression to look for | Observable result |
| --- | --- |
| Two adjacent spans touch at one position | Capacity is reusable at the shared boundary. |
| A passenger retries after losing the response | One persisted booking for the same request identity. |
| A stop includes a wait | The next leg starts at departure. The final ETA includes the wait once. |
| The push worker pauses | A committed inbox entry remains readable. |

Unit tests exercise individual rules. To establish database isolation, use two independent transactions against the same fixture and inspect the committed rows. To establish delivery, check the target device separately.

## Operating the service

Use verified JWT identity for ownership and enforce role and resource checks at the API. Keep document URLs, boarding codes, raw location data and credentials out of logs. Use the [deployment runbook](deploy/README.md) and [host setup](deploy/SETUP.md) for image digests, EC2, SSM and rollback. Deploy additive migrations and compatible API fields before clients request them.

**Further reading** · [Feature and diagram guide](docs/feature-and-diagram-guide.md) · [Business edge cases](docs/business-flows-and-edge-cases.md) · [Database model](docs/database-schema.dbml) · [Upgrade guide](docs/database-schema-and-upgrade.md)

**Clients** · [Mobile](https://github.com/RouteShare-SEP392/Frontend-mobile) · [Admin Web](https://github.com/RouteShare-SEP392/admin-web-application) · [AI interpreter](https://github.com/RouteShare-SEP392/AI-assistant)
