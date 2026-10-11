# System Config BE Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement inline, task-by-task. Do not dispatch subagents; repository rules require inline execution. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cung cấp cấu hình có kiểu cho admin/app và áp dụng bốn chính sách đã duyệt trong tạo/tìm chuyến.

**Architecture:** SettingsModule quản lý registry, DB key/value và GraphQL typed contract. SettingsService là nơi duy nhất đọc/default/validate/ghi cấu hình; TripsService dùng một snapshot mỗi request. Admin writes dùng transaction và PostgreSQL advisory lock, không có cache hay domain events cho CRUD.

**Tech Stack:** NestJS, GraphQL Code-First, TypeORM, PostgreSQL, class-validator, Jest; không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-10-11-system-config-design.md`

## Global Constraints
- BE only; giao diện admin và FE integration do đồng nghiệp thực hiện. Không triển khai phí, booking timeout, strike, Redis cache/subscription/version history.
- Defaults: minCostPerKm=800; maxCostPerKm=2500; defaultSearchRadiusMeters=5000; minDepartureLeadMinutes=15; fixed maxSearchRadiusMeters=5000.
- Giá hữu hạn, >0, <=Number.MAX_SAFE_INTEGER; min<=max. Radius integer 500..5000 mét; lead integer 1..1440 phút.
- Chỉ thiếu dòng được fallback; giá trị hỏng/database lỗi phải báo lỗi tiếng Việt. Bỏ qua giữ nguyên; input null/rỗng/unknown bị từ chối.
- AppSettings query yêu cầu JWT; admin query/mutation JWT trước RolesGuard ADMIN; updated_by lấy từ verified user.
- Search input vẫn km; omission/null dùng default; explicit radius bị clamp tối đa 5km. Không thay PostGIS matching, reminder/grace, buffer lịch hoặc chuyến cũ.
- Nhánh feat/system-config; inline; commit nhỏ theo task. Không stage schema.gql/scripts có sẵn ngoài scope; không tự merge/push main.

## Review Focus
1. App cũ gửi radius=5km rõ ràng: phải giữ explicit selection, không thay bằng admin default (Task 4).
2. Missing DB row khác với giá trị blank/NaN hoặc query lỗi; không silently default (Task 1).
3. Hai admin đồng thời cập nhật key chưa có dòng; không tạo bộ min/max trái quy tắc (Task 2, 5).
4. Mutation dùng null, adminId hoặc fixed ceiling, kể cả gọi service nội bộ; không ghi (Task 2, 3).
5. Admin thay thế giá trị DB hỏng; validate candidate sau merge để có thể sửa được, không tự chữa field bị bỏ qua (Task 2).

## File map
- `src/modules/settings/settings.registry.ts`: keys, field mapping, defaults, parsing/candidate validation; pure functions.
- `src/modules/settings/entities/system-setting.entity.ts`: table metadata, scalar updatedById; không tạo relation từ Trips.
- `src/modules/settings/dto/app-settings.dto.ts`, `dto/update-system-settings.input.ts`: typed output/input.
- `src/modules/settings/settings.service.ts`, `.spec.ts`: read snapshot, admin update transaction.
- `src/modules/settings/settings.resolver.ts`, `.spec.ts`: auth/context and service translation.
- `src/modules/settings/settings.module.ts`: TypeOrm registration, exports SettingsService.
- `src/core/database/migrations/1791676800000-CreateSystemSettings.ts`: table/seed migration (kiểm tra timestamp không trùng trước tạo).
- `src/app.module.ts`, `src/modules/trips/trips.module.ts`, `trips.service.ts`, `trips.service.spec.ts`: DI/integration.
- `src/modules/trips/dto/create-trip.input.ts`, `search-trips.input.ts`: bỏ fixed business defaults/bounds.
- `test/system-settings.integration-spec.ts`, `test/jest-settings-integration.json`: isolated PostgreSQL integration checks.
- `src/schema.gql`: chỉ stage generated hunks của settings/radius DTO.

## Task 1: Registry, entity và read API service
**Interfaces:** AppSettings gồm minCostPerKm/maxCostPerKm number, defaultSearchRadiusMeters/maxSearchRadiusMeters/minDepartureLeadMinutes number. `resolveSettings(rows: Pick<SystemSetting, 'settingKey' | 'settingValue'>[]): AppSettings`; `SettingsService.getAppSettings(): Promise<AppSettings>`; entity fields id/settingKey/settingValue/description/updatedById/createdAt/updatedAt.

- [ ] Write `src/modules/settings/settings.registry.spec.ts` and `settings.service.spec.ts`: defaults khi tất cả/từng key thiếu, valid overrides, blank/whitespace/NaN/Infinity/hex or boolean-like text rejected, zero/out-of-range/fractional int, min>max. Decimal prices remain accepted. Assert selected four keys fetched by one `find` with `In`, no per-key calls. DB exception produces Vietnamese ServiceUnavailableException without raw error.
- [ ] Run `npm test -- --runInBand --runTestsByPath src/modules/settings/settings.registry.spec.ts src/modules/settings/settings.service.spec.ts`; expect failures for missing registry/service.
- [ ] Implement registry with exact four mappings/defaults; validate decimal numeric text strictly (no permissive Number('') or parseFloat('800abc')); return effective fixed ceiling. Create entity/DTO/service/module; validate complete effective object after missing-key fallback. Keep error responses Vietnamese.
- [ ] Register SettingsModule in AppModule. Entity auto-loaded through forFeature; CLI data source's existing `src/**/*.entity.ts` glob discovers it, no new manual entity list.
- [ ] Re-run tests and `npx tsc --noEmit --incremental false --pretty false`; expect PASS/exit 0.
- [ ] Commit only Task 1 files: `feat(settings): expose validated effective configuration`.

## Task 2: Transactional admin update and schema migration
**Consumes:** Task 1 registry, SystemSetting, AppSettings. **Produces:** `SettingsService.updateSettings(adminId: string, input: UpdateSystemSettingsInput): Promise<AppSettings>` and migration class `CreateSystemSettings1791676800000`.

- [ ] Write service tests: empty/null/unknown/maxSearchRadiusMeters/adminId reject without writes; omitted fields unchanged; null not omission; partial min/max compared with persisted counterpart/default; candidate correction of bad overwritten row succeeds; bad untouched row rejects. Query failure masked; mid-upsert failure rolls back. Assert owner is supplied authenticated admin ID, unchanged rows retain metadata. Add registry boundaries including 1/1440 valid minutes and 0/1441 invalid.
- [ ] Run targeted settings tests; expect failing update contract.
- [ ] Implement validation whitelist at service as well as DTO. Use `dataSource.transaction(manager => ...)`; first SQL `SELECT pg_advisory_xact_lock($1, $2)` with exported constants `SETTINGS_LOCK_NAMESPACE=1791676800`, `SETTINGS_LOCK_ID=1`. Read four raw keys inside manager after lock, overlay input before decoding/validating complete candidate. Upsert supplied fields only using manager repository and unique setting_key; descriptions from registry, updatedById=adminId, updatedAt=server time. Return transaction's validated candidate; all writers use this method.
- [ ] Create migration using QueryRunner/Table for schema-aware names. Before coding inspect DB migration history and existing table metadata; if table exists validate expected columns, unique constraint and FK instead of silently accepting incompatible schema. Seed four keys with ON CONFLICT DO NOTHING. UUID default follows existing pgcrypto setup; updated_by nullable FK users.id with ON DELETE SET NULL; timestamp defaults now(). Never synchronize. If pre-existing table ownership is ambiguous, migration down throws Vietnamese refusal rather than deleting existing data; for newly-created table down removes table after confirming migration ownership. Specify ownership using a table comment marker for this migration and test this behavior.
- [ ] Re-run settings tests/typecheck; expect PASS. Migration behavior tested against real local/test PostgreSQL in Task 5, not claimed from mocks.
- [ ] Commit `feat(settings): persist validated admin updates atomically`.

## Task 3: Typed GraphQL contract and authorization
**Consumes:** getAppSettings/updateSettings. **Produces:** queries appSettings/adminSystemSettings and mutation updateSystemSettings, as spec.

- [ ] Write resolver tests and minimal Nest GraphQL contract tests: anonymous denied; USER can read appSettings but cannot admin-read/write; ADMIN can read/write; verified user ID passed to service. Exercise guard order and actual field metadata, not only direct method calls. GraphQL rejects unknown fields/fixed ceiling/adminId and nullable values never treated as omission. No SQL/errors/tokens in output.
- [ ] Run `npm test -- --runInBand --runTestsByPath src/modules/settings/settings.resolver.spec.ts`; expect missing resolver failures.
- [ ] Implement code-first AppSettings ObjectType fields (Float prices, Int radius/minutes), UpdateSystemSettingsInput optional-but-not-null decorators and Vietnamese messages. Resolver only delegates; `@UseGuards(GqlJwtGuard)` for app, `@UseGuards(GqlJwtGuard, RolesGuard)` + `@Roles(UserRole.ADMIN)` for admin operations. `@CurrentUser()` ID passed to updateSettings. No raw key/value API or update-by-key endpoint.
- [ ] Register resolver, generate schema via local schema factory/test without booting Azure. Compare generated schema to original and stage only feature hunks; preserve pre-existing schema.gql changes. Validate query examples from spec against schema.
- [ ] Re-run resolver/guard tests and typecheck; expect PASS. Commit `feat(settings): add authenticated GraphQL configuration API`.

## Task 4: Trip creation and spatial search consume settings
**Consumes:** `SettingsService.getAppSettings()`. **Produces:** create/search use approved settings snapshot; existing TripsResolver API unchanged except optional radius defaults removed.

- [ ] Update TripsService spec DI fixture with SettingsService mock. Write failing tests for min/max price boundaries, changed lead time (including equality), one snapshot read/request, no DB mutation on invalid input, no retroactive trip update. Test config read failure stops operation. Preserve all existing lifecycle scheduling tests.
- [ ] Write search tests with configured default=3000m: both fields omitted use 3000; one omitted/one explicit resolved independently; null uses default; explicit 5km remains 5000; >5km accepted per existing input bounds but clamped to5000; min0.5km. Assert actual SQL parameters and native ST_DWithin/stop order/time-window retained. Add GraphQL coercion test that omitted radius no longer becomes5 before service.
- [ ] Run `npm test -- --runInBand --runTestsByPath src/modules/trips/trips.service.spec.ts`; expect dynamic configuration tests fail against fixed code.
- [ ] Import SettingsModule into TripsModule; inject required SettingsService before optional queue argument; check direct constructors/mocks in `src` and `test` for compatibility. createTrip validates price with one settings snapshot, minDepartureLeadMinutes replaces only create lead15. DTO cost retains IsNumber/finite/positive validation, removes fixed500/3000 bounds. No changes to reminder15, no-show15, schedule buffer30, strike rules, fares or existing rows.
- [ ] searchTrips reads snapshot once; no radius initializers/defaultValue in GraphQL DTO; nullable optional numeric fields; missing/null uses defaultSearchRadiusMeters/1000, explicit value clamp MAX_SEARCH_RADIUS_KM=5. Remove unused DEFAULT_SEARCH_RADIUS_KM after checking consumers or retain documented compatibility export if callers need it. Continue SQL spatial filtering; no in-memory trip filtering.
- [ ] Regenerate only relevant schema hunks; run settings/trips/guard tests, typecheck and `npm run build`; expect PASS. Commit `feat(trips): enforce system-configured creation and search rules`.

## Task 5: PostgreSQL verification and handoff
**Files:** new dedicated integration test/config; no changes to product default connection or production DB.

- [ ] Create dedicated Jest config rooted at repo, matching only `test/system-settings.integration-spec.ts`, ts-jest and existing src alias. Require `SETTINGS_TEST_DATABASE_URL`; refuse missing URL and database name without `_test` suffix. Never implicitly use .env production credentials or skip tests silently. Use isolated random schema, fixture users table and SystemSetting-only TypeORM datasource, synchronize=false; schema-qualified migration objects and connection search_path ensure tests cannot touch public tables. Clean up only owned test schema.
- [ ] Real PostgreSQL tests: migration up/default seed/FK/unique; up preserves existing override; down newly-owned vs pre-existing table refusal; runtime registry fallback after deleting a key. Rollback when second upsert fails, verify no first value/metadata persists. Two independent connections update cross-dependent min/max with key absent; advisory lock serializes, second validates committed first state and invalid candidate leaves consistent rows. Verify lock released on rollback and unrelated fields preserved.
- [ ] Run `npm test -- --config test/jest-settings-integration.json --runInBand` using explicit local/test URL. Expect PASS. If DB unavailable, report integration verification blocked; do not claim transaction/migration verified from unit mocks or point tests at Azure.
- [ ] Execute focused unit/contract/trips/guard tests, `npx tsc --noEmit --incremental false --pretty false`, `npm run build`, `git diff --check`. Review Vietnamese errors, JWT source, snapshot semantics and query count. No full remote suite.
- [ ] Commit `test(settings): verify migration and concurrent configuration writes`.
- [ ] Provide admin/app GraphQL examples using stable fields, radius omission warning for existing FE, defaults and boundary values, migrations/merge order. Update only approved business rules in master context if implementation reveals a required correction; do not add routine implementation logs. Confirm dirty schema/scripts remain separate. Report tests actually executed and integration limitations; do not push/merge without instruction.

## Execution order and review
Tasks 1→2→3→4→5; each commit depends on earlier tasks. Before execution preserve existing workspace edits and use existing feature branch or isolated worktree following repository permissions. Check migration timestamp/table ownership against actual environment before any migration operation. No unrelated auth/maps refactor. Inline self-review at each task and complete branch review before delivery. Written plan approval is required before product implementation.
