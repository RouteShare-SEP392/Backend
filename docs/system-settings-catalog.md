# System settings catalog

This file is the handoff checklist for server-owned product configuration. Update it whenever a feature starts depending on a configurable policy. The runtime registry in `src/modules/settings/settings.registry.ts` remains the source of truth for implemented keys, defaults, and validation.

## API contract

The backend exposes one typed configuration API rather than one endpoint per key:

- `appSettings: AppSettings!` requires an authenticated user and returns effective values.
- `adminSystemSettings: AppSettings!` requires `ADMIN` and returns the same effective values for administration.
- `updateSystemSettings(input: UpdateSystemSettingsInput!): AppSettings!` requires `ADMIN`; omitted fields keep their current row or default and supplied fields are atomically upserted.

Clients use GraphQL fields only. Database keys are internal and administrators cannot create arbitrary keys. A missing row uses the registry default. An invalid stored value or a database/query error fails visibly; it must not silently fall back.

## Implemented settings

| GraphQL field | Internal DB key | Default | Validation | Current consumers |
|---|---|---:|---|---|
| `minCostPerKm` | `min_cost_per_km` | 800 VND/km | finite number, greater than 0, and no greater than `maxCostPerKm` | trip creation price validation |
| `maxCostPerKm` | `max_cost_per_km` | 2,500 VND/km | finite number, greater than 0, and no less than `minCostPerKm` | trip creation price validation |
| `defaultSearchRadiusMeters` | `default_search_radius_meters` | 5,000 m | integer from 500 to 5,000 | trip search when the client omits pickup/drop-off radius |
| `minDepartureLeadMinutes` | `min_departure_lead_minutes` | 15 min | integer from 1 to 1,440 | trip creation minimum lead time |
| `maxStopWaitMinutes` | `trip.max_stop_wait_minutes` | 30 min | integer from 1 to 1,440 | trip preview/creation and persisted stop-wait snapshot |
| `maxWaypointDistanceMeters` | `trip.max_waypoint_distance_meters` | 1,000 m | integer from 100 to 5,000 | baseline waypoint/rest-stop validation and previews |

`maxSearchRadiusMeters = 5000` is a fixed response field and safety ceiling. It is not stored and cannot be updated by an administrator.

## Planned settings not yet in the API

The active-trip design requires the following server-owned policies, but their GraphQL field names, DB keys, registry entries, migration rows, and consumers are not implemented yet. Treat this list as required input when that feature is built; do not claim these settings are available from `appSettings` today.

| Planned policy | Proposed default / constraint | Intended consumer |
|---|---|---|
| Moving location upload interval | 5 seconds | active driver tracking ingestion/mobile scheduling |
| Stationary location heartbeat | 15 seconds | active driver tracking ingestion/mobile scheduling |
| Focused viewer refresh interval | 5 seconds | active-trip passenger/driver viewer |
| Maximum GPS sample age | 30 seconds | active-trip location authorization and actions |
| Maximum future timestamp skew | 5 seconds | tracking ingestion validation |
| Maximum usable GPS accuracy | 50 m | progress, proximity, BOARD/ALIGHT/finish validation |
| Operation proximity radius | 150 m | arrival, BOARD, ALIGHT, and finish policy |
| Off-route threshold | 100 m | route-progress policy |
| Passed-pickup sample count | 2 consecutive usable samples | absence/reporting eligibility |
| Passed-pickup route distance | 100 route metres | absence/reporting eligibility |
| Operation evidence retention | 30 days unless dispute-held | cleanup/retention job |

Boarding code length (four digits) and failed-guess limit (five per five minutes) are confirmed security behavior. Before making either administrator-configurable, review whether exposing it creates avoidable security or compatibility risk.

## Feature implementation checklist

When a new flow needs server-owned configuration:

1. Add the requirement to this catalog while designing the flow, including units, default, bounds, relationships, consumer, and whether admin/app clients need to see it.
2. Add the typed registry entry, GraphQL output/update fields, validation, idempotent seed migration, and focused tests in the same implementation slice.
3. Read one settings snapshot per request/transaction and persist policy snapshots when later admin changes must not rewrite existing business records.
4. Update this table from planned to implemented only after the runtime consumer and API are both present and verified.

The seed migration is recovery/bootstrap behavior only: `ON CONFLICT DO NOTHING` fills missing rows without overwriting administrator values. Deleting rows is therefore safe for runtime reads because defaults apply, but running migrations does not rerun an already-applied migration; use the admin mutation or an explicit idempotent recovery migration to persist rows again.
