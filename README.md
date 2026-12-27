# RouteShare Backend

A NestJS and TypeScript API for sharing seats on existing routes. PostgreSQL and PostGIS own reservations and route geometry. Redis coordinates short-lived state, BullMQ schedules work, and GraphQL serves the mobile and admin clients.

[Run locally](#run-locally) · [Database transactions](#database-transactions) · [Spatial queries](#spatial-queries-and-provider-cost) · [Redis](#what-belongs-in-redis) · [BullMQ](#bullmq-and-retry-policy) · [Outbox](#transactional-outbox-and-crash-recovery) · [Real-time updates](#real-time-updates-and-polling) · [Tests](#verify-the-invariants)

## Engineering decisions

| Failure mode or bottleneck | Mechanism | Cost or limit |
| --- | --- | --- |
| Two writes observe the last seat | Lock the trip, then recheck all overlapping spans | Writes on a popular trip can queue behind one another. |
| Concurrent publications both see an empty calendar | Transaction-scoped PostgreSQL advisory locks | Every participating write path must follow the same locking protocol. |
| A committed response is lost | Passenger-scoped unique key and input fingerprint | Clients must preserve the original request identity. |
| A list of route options triggers N+1 geometry queries | Lazy, request-scoped batching and PostGIS slicing | One query can still process many vertices. |
| Several candidates need the same external route | Coalesce in-flight promises and cache successful paths | Process-local caches do not coordinate replicas. |
| A worker dies after claiming a notification | Transactional outbox, expiring leases and fencing tokens | External delivery can still repeat. |
| Chat clients connect to different API instances | Redis Pub/Sub and GraphQL subscriptions | Missed signals require reconciliation from stored history. |

## Architecture and ownership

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

The [NestJS application](src/app.module.ts) is a modular monolith. GraphQL resolvers delegate to application services. A command owns the transaction and passes its TypeORM EntityManager to collaborating writers. This lets booking, seat allocation, wallet and inbox changes share a commit boundary. Pure engines perform calculations without holding database connections of their own.

The [generated GraphQL schema](src/schema.gql) is the client contract. The [private interpreter](https://github.com/RouteShare-SEP392/AI-assistant) returns structured intent. NestJS retains authenticated ownership checks and the authority to execute commands.

## Database transactions

### Atomic booking creation

**Failure case.** A booking insert succeeds, a wallet hold succeeds, then a segment insert fails. Committing these steps independently would leave reserved money attached to an incomplete journey.

The [command service](src/modules/bookings/services/booking-command.service.ts) resolves meeting labels before entering the transaction. The [writer](src/modules/bookings/services/booking-writer.service.ts) uses the caller's manager for the dependent writes. The ordinary path is summarized below.

```text
Before transaction     Check for a replay, resolve meeting labels
BEGIN
  Lock in order        Recurring template if linked → trip row → passenger schedule
  Revalidate           Check request identity, deadline, route, capacity and accepted quote
  Persist              Insert booking, reserve wallet funds if applicable, save leg spans
  Reconcile            For confirmed seats, reject pending requests that no longer fit
  Record intent        Persist inbox and notification work using the same manager
COMMIT
After commit           Attempt immediate queue submission
```

The [lock helpers](src/modules/trips/services/recurring/recurring-priority-data.ts) use a row lock for the linked template and an advisory lock keyed by passenger ID. The trip row protects inventory on one trip. The passenger lock coordinates schedule checks across different trips.

A failed write inside the transaction rolls back its preceding database changes. The [wallet hold service](src/modules/wallets/services/accounts/booking-wallet-hold.service.ts) explicitly requires an active transaction. Failure to enqueue after commit has a different recovery path through the outbox.

### Choosing a lock for the race

| Concurrent operation | Critical section | Why this scope |
| --- | --- | --- |
| Confirm two requests on one trip | [Booking transition](src/modules/bookings/services/booking-command.service.ts) acquires the recurring fence, trip row, passenger schedule lock and booking row in order, then checks current state. | Locking only the two distinct booking rows would let both transactions observe the same free seat. |
| Publish overlapping trips | [Schedule service](src/modules/trips/services/publication/trip-schedule.service.ts) uses `pg_advisory_xact_lock` on a driver key followed by sorted, deduplicated vehicle keys. | An empty time range has no existing trip row to lock. Consistent ordering reduces deadlock risk. |
| Publish a recurring batch | [Recurring service](src/modules/trips/services/recurring/recurring-trips.service.ts) rechecks eligibility and conflicts before committing selected occurrences together. | A preview can become stale between rendering and submission. A larger batch holds resources longer. |
| Dispatch work concurrently | [Outbox scanner](src/modules/notifications/services/notification-push-dispatcher.service.ts) uses `FOR UPDATE SKIP LOCKED` for short claims. | Another worker can take a different row. Skipping an occupied seat check would be unsafe. |

**Deadline race.** A request arrives at 07:48:59 and waits for a lock until after the 07:49 deadline. The transition reads PostgreSQL's `clock_timestamp()` after acquiring locks. A transaction-start timestamp could admit a late confirmation. On expiry the transaction records the expired state and notification intent, then the caller reports a conflict after commit. Throwing inside the transaction would undo the expiry. See the [regression tests](src/modules/bookings/services/booking-command.service.spec.ts).

### Idempotency under concurrent retries

Two identical submissions can both miss a preflight lookup. The [database constraint](src/core/database/migrations/1792540800000-BookingCommandsAndNotificationOutbox.ts) enforces `UNIQUE (passenger_id, client_request_id)` across API instances. The command checks again under lock. On a PostgreSQL unique violation (`23505`), it looks up the scoped request and compares its fingerprint before returning the existing booking. If there is no matching record, it propagates the error.

- **Same key, same input** — recover the original booking without a second notification.
- **Same key, changed input** — reject conflicting reuse, including a changed pickup appointment.
- **Different keys, overlapping inventory** — rely on the trip lock and occupancy check.

### Computing capacity inside the lock

The [seat engine](src/modules/bookings/engines/seat-capacity.engine.ts) converts each reservation into half-open spans on ordered legs. For a requested span it clips the confirmed overlaps, emits occupancy deltas, sorts exits before entries at equal positions and tracks peak occupancy. Fractions use integer units at a scale of one billion.

```text
Seats offered       2
Booking A           [0.10, 0.50)    1 seat
Booking B           [0.50, 0.90)    1 seat
Requested span      [0.20, 0.80)    peak occupancy 1, minimum availability 1
```

Summing all matching bookings would count both seats as occupied. The sweep correctly reuses the seat at 0.50. For each requested span, scanning N supplied reservations and sorting K overlapping intervals costs O(N + K log K) time and O(K) event storage. Measure lock wait separately from computation time before optimizing a busy trip.

## Spatial queries and provider cost

### Shrink the candidate set before routing

1. **Spatial filtering.** The [candidate query](src/modules/trips/services/search/trip-route-candidates.service.ts) uses `ST_DWithin` against `geometry::geography`. The [GiST expression index](src/core/database/migrations/1792454400000-CreateBookingFoundation.ts) matches that cast. A wide radius or dense corridor can still return many rows.
2. **Position disambiguation.** On a loop, identical coordinates can refer to different visits. [Projection SQL](src/modules/trips/services/search/trip-route-position-query.ts) combines the leg, fractional position and proximity. The nearest geometric pair can be backwards or full.
3. **Batched occupancy.** The [search service](src/modules/trips/services/search/trip-search.service.ts) reads confirmed spans for candidate trip IDs together. It checks the requested interval before presenting alternatives. The write path repeats the check under lock.
4. **Access ranking.** The [scorer](src/modules/trips/services/search/walking-pairs.ts) adds the two access distances. Missing required paths score as infinity. A bounded candidate search cannot guarantee a global optimum.

### Avoiding N+1 geometry reads

The [geometry loader](src/modules/trips/services/search/search-geometry.ts) shares one lazy promise across results and nested options. It passes ordered spans through `jsonb_to_recordset`, joins the persisted legs, clips them with `ST_LineSubstring` and groups the output by option and leg order. Omitting the geometry field avoids that work. Requesting several options does not require a fresh Directions call per segment.

### Bounding external calls

| Path | Implementation | Limitation |
| --- | --- | --- |
| Driver itinerary | [Ordered routing](src/modules/maps/services/routing.service.ts) sends seven ordered locations in one request for a five-stop route, validates six returned legs and caches the result in Redis for 24 hours. | Editing the order changes the cache key. A sequence of distinct edits can generate multiple requests. |
| Passenger access | [Access routing](src/modules/maps/services/walking.service.ts) deduplicates directed paths within a session, shares in-flight promises within a process and caches up to 256 successful paths for 300 seconds. | Cold replicas can repeat work. A cache hit says nothing about live seat availability. |

Three pickups sharing a dropoff yield six access-leg references but only four distinct paths if all pickup approaches differ. The [engineering limits](src/core/route-matching.config.ts) cap a session at 48 access requests, six concurrent calls and a 3.5 s budget with a 1.8 s per-call ceiling. These are work limits, not an end-to-end latency guarantee.

The access estimator uses Goong's bike profile and 75 m/min to approximate walking time. Actual pedestrian access can differ. See the [matching report](docs/route-matching-report.md) and [server settings](docs/system-settings-catalog.md).

## What belongs in Redis?

Ask what would happen if a key disappeared. A route can be recomputed. A missing boarding challenge requires a controlled reissue. A missing reservation would oversell a seat. This distinction drives the storage choices.

| Use case | Mechanism | Failure behavior |
| --- | --- | --- |
| [Driver route geometry](src/modules/maps/services/routing.service.ts) | Cache-aside with a 24-hour TTL for computed routes and route legs | Cache misses can require another provider call. Cached geometry grants no seats. |
| [Boarding challenge](src/modules/bookings/services/boarding-code.service.ts) | Booking-scoped code and atomic Lua checks. Five failed attempts trigger a five-minute window. | Strict Redis errors block verification. An authorized passenger can obtain a new challenge after key loss. |
| [Assistant session](src/modules/assistant/services/assistant-session.service.ts) | Expiring session, message fingerprint, claim token and deadline | A stale worker cannot overwrite a newer turn. Durable bookings survive session expiry. |
| [Live position](src/modules/trips/services/active/trip-position.service.ts) | Strict reads and writes for transient trip position | A missing or stale fix cannot prove boarding, absence or completion. |
| [Redis Pub/Sub](src/modules/chat/services/chat-updates.service.ts) | Fan out chat change signals to connected API instances | A disconnected subscriber can miss a signal. Reconcile from persisted history. |
| BullMQ | Delayed lifecycle work and push delivery | Investigate queue health and persisted pending work before retrying. Provider acceptance and device delivery are separate events. |

The [Redis wrapper](src/core/redis/redis.service.ts) supports process-local fallback for some operations. Strict operations require Redis. Local fallback cannot coordinate replicas, and readiness can fail even if a cached screen still responds.

**Why Lua for boarding?** A separate read, comparison and increment could let concurrent guesses observe the same remaining allowance. A script checks the counter and updates it atomically. The database still records the authoritative boarding event. Redis atomicity does not extend across a PostgreSQL commit.

## BullMQ and retry policy

A departure reminder should run later. A push that failed because a provider briefly timed out should run again. A rejected booking should stay rejected. The queue handles scheduling and execution. Domain code decides whether an action is still valid.

| Workload | Scheduling and retry policy | Why it differs |
| --- | --- | --- |
| [Trip lifecycle](src/modules/trips/services/lifecycle/trip-lifecycle-scheduler.service.ts) | Delayed reminders and no-show checks use trip-specific job IDs, three attempts and exponential backoff starting at 1 s. | A delayed job can wake after the trip has changed. The [processor](src/modules/trips/queues/trip-lifecycle.processor.ts) runs lifecycle logic against current state. |
| [Notification push](src/modules/notifications/queues/notification-push.queue.ts) | Five attempts with exponential backoff, a 2 s base and 0.25 jitter. Existing unfinished jobs with the same ID suppress duplicate enqueueing. | Jitter spreads retries when many deliveries fail together. A completed job cannot serve as a permanent deduplication record. |
| [Recurring work](src/modules/trips/services/recurring/recurring-work-dispatcher.service.ts) | A dispatch job carries a work ID and uses a generation-specific job ID with one BullMQ attempt. | Inspect the durable work record and dispatch generation to understand recovery. Queue acceptance alone cannot prove a batch was published. |

**Two distinct retry budgets.** BullMQ counts attempts to execute a job, including the initial execution. The [push policy](src/modules/notifications/services/notification-push-policy.ts) also limits delivery attempts per device and lets the worker check whether a notice is still relevant. Five job attempts do not imply five sends to every device. A permanent failure, an expired notice or a previously successful device changes what remains eligible.

## Transactional outbox and crash recovery

`Database commit → enqueue job` has a failure window. An API crash between those steps leaves a valid booking with no queued notification. Reversing the order could notify someone about a transaction that later rolls back.

```mermaid
sequenceDiagram
  participant A as Booking service
  participant D as PostgreSQL
  participant Q as BullMQ
  participant W as Push worker
  participant F as Push provider
  A->>D: Commit decision, inbox and outbox together
  alt Immediate enqueue succeeds
    A->>Q: Enqueue outbox ID
  else Enqueue missed
    D-->>A: Dispatcher scan finds due work
    A->>Q: Enqueue recovered ID
  end
  Q->>W: Deliver job
  W->>D: Claim lease and fencing token
  W->>F: Send eligible notifications
  F-->>W: Per-device outcomes
  W->>D: Record outcomes while token is current
```

The dispatcher scans on startup and every 30 seconds. A worker lease lasts 120 seconds. These are recovery parameters, not promised delivery times. The immediate enqueue path normally avoids waiting for the scan.

[Push processing](src/modules/notifications/services/notification-push-outbox.service.ts) tracks device attempts and retry outcomes. A user can read an inbox entry even if their phone never receives a push.

The [dispatcher](src/modules/notifications/services/notification-push-dispatcher.service.ts) scans pending work and expired leases using PostgreSQL's **FOR UPDATE SKIP LOCKED**. A short dispatch window limits immediate duplicate submissions. The worker acquires a separate lease with a unique fencing token. A late worker must still own that token to record its outcome. Database locks are released before external network calls.

If a provider accepts a message and the worker crashes before recording success, another attempt may occur. Fencing protects the database from stale updates. It cannot promise exactly-once delivery on someone else's network.

When troubleshooting, distinguish four observations in order: committed booking, inbox row, outbox attempt, provider response. A delayed push alone is insufficient reason to replay a booking mutation.

## Real-time updates and polling

Chat needs a fast signal that something changed. A trip map needs the latest authorized position. A push notification needs recoverable delivery work. Choosing the transport starts with asking what the receiver needs after a disconnect.

### Redis Pub/Sub and GraphQL subscriptions

Suppose a passenger sends a message through API instance A while the driver has a WebSocket connected to instance B.

```mermaid
sequenceDiagram
  participant A as API instance A
  participant R as Redis Pub/Sub
  participant B as API instance B
  participant M as Driver phone
  A->>A: Notify local listeners
  A->>R: Publish conversation key
  R-->>B: Relay change signal
  B->>B: Check subscriber access
  B-->>M: GraphQL subscription yields true
  M->>B: Request current conversation history
  B-->>M: Authorized messages
```

[ChatUpdatesService](src/modules/chat/services/chat-updates.service.ts) combines a local Node.js EventEmitter with separate Redis publisher and subscriber connections on `routeshare:booking-chat:changed`. The Redis payload is a conversation key. Message bodies stay in the authorized history read. Local listeners may observe both the immediate event and its Redis echo, so a signal means “refresh” rather than “append one message.”

The [GraphQL transport](src/core/graphql/graphql.module.ts) uses WebSockets. The [subscription resolver](src/modules/chat/chat-subscription.resolver.ts) verifies the JWT, checks access for booking or enrollment chat, checks it again on subsequent signals and stops at token expiry.

**The query–subscribe race.** A message can arrive after the initial history query but before the socket listener is registered. The resolver registers its listener first, then yields an initial signal so [Mobile](https://github.com/RouteShare-SEP392/Frontend-mobile/blob/main/src/hooks/use-booking-chat.ts) can refresh. Redis Pub/Sub has no replay log. A missed signal requires a fresh history read, for example after resubscription. A Redis outage can delay cross-instance updates even while local listeners still work.

### Foreground polling and recovery scans

| Loop | When it runs | What it reconciles |
| --- | --- | --- |
| [Active trip detail](https://github.com/RouteShare-SEP392/Frontend-mobile/blob/main/src/hooks/use-active-trip.ts) | Mobile uses `viewerPollSeconds` with a 5 s fallback while the view is enabled, present and idle. | Current authorized trip state and progress. A later snapshot can supersede older positions. |
| [Home summary](https://github.com/RouteShare-SEP392/Frontend-mobile/blob/main/src/hooks/use-active-trips-home.ts) | A 15 s interval runs only when enabled with active trips and no loading or error state. | Summaries without a permanent polling loop for an empty list. |
| [Outbox dispatcher](src/modules/notifications/services/notification-push-dispatcher.service.ts) | Backend scans for due work and expired leases independently of connected phones. | Delivery work that must survive an API or worker restart. |

For capacity planning, 1,000 continuously active viewers polling every five seconds would generate roughly 200 reads per second before retries and other traffic. This is an illustrative load estimate, not a benchmark. Measure concurrent viewers, response time and database load before changing the interval. A shorter interval cannot make a stale GPS fix more accurate.

## Diagnosing bottlenecks

The following are investigation steps. They describe what to measure before tuning, without assuming a production baseline.

| Symptom | First measurement | Decision it informs |
| --- | --- | --- |
| Slow searches in dense areas | On representative local data, run `EXPLAIN (ANALYZE, BUFFERS)` on the read-only candidate query. Compare estimated and actual rows, index use and rows reaching projection. | Separate poor spatial selectivity from expensive route slicing or provider latency. |
| High booking latency on one trip | Compare transaction duration with lock waits in `pg_stat_activity` and blockers from `pg_blocking_pids`. | Reduce time in the critical section before increasing the connection pool. |
| Provider quota spikes | Count unique directed paths, cache hits, in-flight joins and timeouts per search and per instance. | Distinguish duplicate calls from genuinely distinct candidate routes. |
| Push backlog grows | Compare oldest due outbox age, expired leases, queue latency and per-device failures. | Identify dispatcher starvation, worker saturation or a provider outage before adding retries. |
| Chat appears stale on one instance | Compare stored history with subscription access, Redis connectivity and client refreshes. | Isolate a missing signal from a failed message write. |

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

## Verify the invariants

Run focused checks from the repository root. Use an isolated local database for integration tests that write records.

```sh
npm run build
npm test -- --runInBand seat-capacity.engine trip-search.service walking.service trip-schedule.service booking-wallet-hold.service
npm test -- --runInBand boarding-code.service booking-command.service notification-push-outbox.service
npm test -- --runInBand chat-subscription.resolver trip-lifecycle-scheduler.service notification-push-dispatcher.service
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
