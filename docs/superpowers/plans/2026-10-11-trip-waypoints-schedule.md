# Trip Waypoints and Departure Schedule — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement inline, task-by-task. Do not dispatch subagents; repository rules require inline execution. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đăng chuyến qua tối đa 5 điểm dừng nghỉ, tính đúng giờ đến từng chặng và cho tài xế chọn giờ rời trong giới hạn admin cấu hình.

**Architecture:** Routing từng chặng dùng Goong/Redis hiện có; TripScheduleEngine thuần tính lịch, được dùng chung bởi preview và create ở BE. SettingsService cung cấp typed snapshot; TripsService lưu tuyến, lịch và metadata chặng trong transaction. FE giữ draft riêng, preview tuyến ở bước 3 và chọn giờ rời ở bước 4; không gọi routing khi chỉ sửa giờ/giá/panel.

**Tech Stack:** NestJS, GraphQL Code-First, TypeORM/PostgreSQL/PostGIS, Redis, Jest; Expo 57, React Native, Apollo Client, Goong/MapLibre và React Native Testing Library. Không thêm dependency hoặc dịch vụ.

**Spec:** `../specs/2026-10-11-trip-waypoints-schedule-design.md` — đã được người dùng duyệt 11/10/2026.

## Global Constraints
- Chỉ đợt A: tạo chuyến/lịch trình. Không triển khai hoặc tuyên bố hoàn thành matching/booking dọc tuyến, giữ ghế hay quyết toán của đợt B.
- Điểm nghỉ tùy chọn không giới hạn nơi khách đón/trả, không thay isInstantBooking. Auto duyệt mọi booking đáp ứng điều kiện; manual preview rồi duyệt/từ chối. Không thêm duyệt địa điểm riêng.
- MAX_TRIP_WAYPOINTS=5. maxStopWaitMinutes default=30, integer 1..1440; chỉ thiếu dòng được fallback; config hỏng/DB lỗi báo lỗi tiếng Việt.
- ETA_i=departure_(i-1)+legDurationSeconds_i. ETA_i <= departure_i <= ETA_i+maxStopWaitMinutes*60 giây. Không lấy arrival do client gửi làm sự thật.
- Admin đổi config không sửa chuyến đã đăng; create mới dùng snapshot hiện hành và lưu giới hạn áp dụng. Buffer lịch 30 phút độc lập với maxStopWaitMinutes.
- Sửa tuyến/ETA: giờ rời đã chọn còn hợp lệ thì giữ, không hợp lệ thì chặn đăng và yêu cầu chọn lại. Giá trị chưa chọn đi theo ETA mới.
- Giữ wizard 4 bước, Android ưu tiên; tất cả UI/lỗi tiếng Việt; không GPS background, không provider fallback, không lộ Goong server key.
- Giữ công thức giá hiện hành và các kiểm tra quyền tạo chuyến; dừng không sinh phí theo phút. Không CRUD events, không synchronize production.
- Thực hiện trên feat/* riêng FE/BE khi bắt đầu code. Không gộp dirty schema/scripts/Google sign-in/layout. Không tự push hoặc merge main.

## Review Focus
1. Route cache làm tròn tọa độ gây trả sai chặng ngắn/điểm gần nhau: key tuyến mới phải phân biệt tọa độ đầy đủ và thứ tự (Task 2).
2. ETA có giây, picker chọn theo phút hoặc qua ngày: lower bound làm tròn lên phút, upper bound làm tròn xuống; đi ngay giữ timestamp ETA chính xác (Task 3, 7).
3. Chọn địa chỉ về muộn sau khi xóa/sắp xếp waypoint: callback phải theo stable ID, không ghi sang điểm khác hoặc phục hồi điểm đã xóa (Task 6).
4. Config/routing đổi giữa preview-submit: create tính lại từ BE, reject lịch không hợp lệ và giữ draft; không âm thầm đổi giờ đăng (Task 4, 7).
5. Hai create cùng driver/vehicle vượt qua pre-check: recheck conflict bên trong transaction với khóa driver/vehicle, không chỉ thay arrival của check ngoài transaction (Task 4, 8).

## Phụ thuộc và thứ tự merge
- Tiền đề BE: hoàn thành/merge `docs/superpowers/plans/2026-10-11-system-config.md`. Đây là plan đã có, không lặp toàn bộ SettingsModule ở feature mới. Task 1 mở rộng contract đó.
- Tiền đề FE: nhánh map/GPS hiện có được tích hợp hoặc feature mới được tạo từ base có các component Goong đã duyệt. Giữ phiên bản Expo theo lockfile.
- BE Task 1 -> 2 -> 3 -> 4; FE có thể chuẩn bị type/fixture sau contract Task 2-3, nhưng tích hợp chỉ sau BE Task 4 chạy ổn. FE Task 5 -> 6 -> 7; Task 8 nghiệm thu chung.
- Nhánh đề xuất: BE/FE cùng `feat/trip-waypoints-schedule` trong mỗi repo, chỉ tạo khi người dùng cho triển khai. Migration trước BE deploy; BE backward compatible trước FE.
- Đợt B cần spec/plan riêng sau A, gồm projected pickup/dropoff, route progress trên tuyến lặp, transaction ghế theo đoạn và contract booking. Không dùng route metadata ở A làm bằng chứng đã giữ được ghế.

## Contract chung
- BE `TripWaypointInput extends TripStopInput`: `plannedDepartureTime?: Date` (GraphQL Date nullable, không default trên schema). Omission là đi ngay; explicit null bị từ chối. Giữ input origin/destination cũ.
- BE `PreviewTripRouteInput`: origin/destination LatLngInput, waypoints LatLngInput[] optional tối đa 5, departureTime Date, waypointDepartures Date[] optional; nếu có list thì length=N, cho nullable items biểu thị đi ngay. Không có userId, route geometry, arrival, duration hoặc giá client-authoritative.
- Query JWT `previewTripRoute(input: PreviewTripRouteInput!): TripRoutePreview!`; gồm distanceMeters/distanceKm/durationSeconds/durationMinutes/polyline/points, legs[], stops[], maxStopWaitMinutes, estimatedArrivalTime, totalDurationMinutes.
- `RouteLegData`: sequenceOrder (0..N), distanceMeters, durationSeconds, polyline, points RoutePoint[]. `TripScheduleStop`: sequenceOrder, plannedArrivalTime, plannedDepartureTime.
- BE engine `buildTripSchedule(departureTime: Date, legDurationsSeconds: readonly number[], waypointDepartures: readonly (Date | undefined)[], maxStopWaitMinutes: number): TripScheduleResult`; result stops[], estimatedArrivalTime, totalDurationMinutes (ceil elapsed seconds/60).
- FE `PublishWaypointDraft`: id string, location GeoAddress, departureIso?: string. Stable id không gửi làm DB id; giờ đến derived. Chưa chọn giờ => undefined, luôn đi theo ETA mới.
- FE `computePublishSchedule(departureIso: string, legDurationsSeconds: readonly number[], waypointDepartures: readonly (string | undefined)[], maxStopWaitMinutes: number): PublishSchedulePreview`; stops[] + waypointErrors[] + estimatedArrivalIso + isValid. Giữ invalid user value; tính fallback ETA phía sau bằng giờ đến tại điểm invalid để UI không crash, nhưng isValid=false và không cho submit.

## Task 1 — Mở rộng typed system config
**Files BE:** Modify `src/modules/settings/settings.registry.ts`, `settings.service.ts`, `dto/app-settings.dto.ts`, `dto/update-system-settings.input.ts`, các `.spec.ts` tương ứng từ plan system-config. Create `src/core/database/migrations/1791676801000-AddStopWaitSetting.ts` (kiểm tra timestamp không trùng).
**Produces:** `SettingsService.getAppSettings()` thêm maxStopWaitMinutes; default 30, DB key `trip.max_stop_wait_minutes`; admin input nullable schema nhưng explicit null bị reject như các setting đã có.
- [x] Viết test missing row ->30, override 1/30/1440, reject 0/1441/fraction/blank/NaN, query lỗi không fallback; admin/ownership/atomic updates giữ nguyên.
- [x] Chạy targeted settings tests bằng `npm test -- --runInBand --runTestsByPath src/modules/settings/settings.registry.spec.ts src/modules/settings/settings.service.spec.ts src/modules/settings/settings.resolver.spec.ts`; xác nhận case mới fail trước code.
- [x] Thêm registry mapping/DTO, expand snapshot query và candidate validation; admin get/update vẫn JWT trước ADMIN, updatedBy lấy verified user. Không Redis settings cache, không relation trip->settings.
- [x] Migration insert default row nếu chưa có, không overwrite admin value; down giữ nguyên dòng cấu hình (no-op có giải thích) để không xóa giá trị admin đã chỉnh; không xóa table settings. Chạy up/down trên PostgreSQL local tách biệt, không remote Azure.
- [x] Re-run tests + `npx tsc --noEmit --incremental false --pretty false`; commit `feat(settings): configure waypoint departure limit`.

## Task 2 — Routing thực qua từng điểm, trả dữ liệu từng chặng
**Files BE:** Modify `src/modules/maps/routing.service.ts`, `routing.service.spec.ts`, `dto/route-result.dto.ts`, `maps.module.ts`; Create `trip-routing.service.ts`, `trip-routing.service.spec.ts` trong `src/modules/maps/` và `utils/polyline.ts`, `utils/polyline.spec.ts`.
**Produces:** `TripRoutingService.computeTripRoute(origin: LatLngInput, destination: LatLngInput, waypoints: readonly LatLngInput[]): Promise<ComputedTripRoute>` (totals, encoded combined polyline, points, legs).
- [x] Viết tests 0/1/5 waypoint, đúng thứ tự dù fetch hoàn thành đảo thứ tự, thứ tự khác không chung kết quả, tọa độ gần nhau không trùng cache, lỗi/geometry rỗng không nối đường thẳng, total cộng từ mét/giây trước khi round.
- [x] Run `npm test -- --runInBand --runTestsByPath src/modules/maps/trip-routing.service.spec.ts src/modules/maps/routing.service.spec.ts src/modules/maps/utils/polyline.spec.ts`; xác nhận fail contract mới.
- [x] Orchestrate các cặp liên tiếp, tối đa 2 lookup cùng lúc bằng helper nhỏ không dependency. Dùng cache mới `route:goong:v3` với đầy đủ tọa độ và profile hiện hành; không dùng key v2 làm tròn 4 chữ số cho tuyến mới. Giữ legacy query computeRoute tương thích.
- [x] Extract encode/decode polyline helper, validate response geometry >=2 finite points và duration/distance hữu hạn không âm; thiếu geometry báo tiếng Việt, không dùng origin/destination thẳng làm route. Ghép biên trùng đúng một điểm, không bỏ điểm quay lại không liên tiếp. Không log URL chứa API key.
- [x] Export TripRoutingService qua MapsModule, DTO ComputedTripRoute/RouteLegData. Re-run tests/typecheck; commit `feat(maps): compute ordered waypoint route legs`.

## Task 3 — Bộ tính lịch, waypoint DTO và preview có xác thực
**Files BE:** Create `src/modules/trips/engines/trip-schedule.engine.ts`, `.spec.ts`, `dto/trip-waypoint.input.ts`, `dto/preview-trip-route.input.ts`, `dto/trip-route-preview.dto.ts`, `trips.resolver.spec.ts` nếu chưa có, `test/fixtures/trip-schedule.json`; Modify `dto/create-trip.input.ts`, `dto/trip-stop.input.ts`, `trips.service.ts`, `trips.resolver.ts`, `trips.module.ts`.
**Consumes:** Task 1 settings snapshot + Task 2 RouteLegData. **Produces:** buildTripSchedule và previewTripRoute contract phía trên.
- [x] Viết engine tests: đi ngay, +30 phút exact valid, -1ms/+1ms invalid, nhiều lần nghỉ cộng dồn, crossing midnight/year, invalid dates/durations/list length; dùng timestamp UTC, không timezone host. Viết `test/fixtures/trip-schedule.json` với input và expected timestamps tính tay cho các case đã duyệt; FE copy sang `src/__tests__/fixtures/trip-schedule.json`, không sinh expected từ chính engine đang test.
- [x] Viết DTO/resolver tests: array/object/null/6 waypoints, latitude ngoài -90..90/longitude ngoài -180..180, NaN, điểm liên tiếp trùng, điểm lặp không liên tiếp vẫn hợp lệ; preview không có JWT bị chặn. Create không nhận arrival/duration/userId tùy ý.
- [x] Run engine/resolver tests targeted, xác nhận fail. Implement pure engine tính bằng milliseconds; omitted departure=ETA, reject invalid với index điểm và thông báo tiếng Việt, không tự clamp giờ.
- [x] Thêm TripWaypointInput kế thừa validation địa chỉ/tọa độ, ValidateNested/IsArray/ArrayMaxSize và explicit null handling. Chuyến app cũ có waypoint không gửi giờ rời vẫn đi ngay; endpoints contract cũ không đổi.
- [x] Preview service đọc một settings snapshot, computeTripRoute và buildTripSchedule; trả output typed. Resolver chỉ translate request và gọi service, dùng GqlJwtGuard; không RequireApprovedDriverGuard cho preview nhưng create vẫn giữ guard KYC. Generate schema chỉ hunks feature, không stage dirty unrelated schema.
- [x] Re-run tests + typecheck; commit `feat(trips): preview validated waypoint schedules`.

## Task 4 — Persist tuyến/lịch và chống trùng lịch trong transaction
**Files BE:** Create `src/modules/trips/entities/trip-route-leg.entity.ts`, `src/core/database/migrations/1791676802000-AddTripRouteLegsAndStopWaitSnapshot.ts`, `test/trip-schedule.integration-spec.ts`, `test/jest-trip-schedule-integration.json`; Modify `entities/trip.entity.ts`, `trips.module.ts`, `trips.service.ts`, `trips.service.spec.ts`.
**Schema:** `trip_route_legs` id UUID, trip_id FK cascade, sequence_order int unique(trip_id,sequence_order), distance_meters int, duration_seconds int, geometry LineString SRID4326 NOT NULL; nonnegative CHECKs. Trip thêm nullable `max_stop_wait_minutes_snapshot` int CHECK 1..1440 để giữ old rows; new create always populate. Đây là metadata đường đi, không thay trip_legs/booking_segments trong thiết kế quyết toán.
- [x] Viết service tests create 0/nhiều waypoint, persisted arrival/departure/legs/totals/snapshot đúng, 1 chặng lỗi không transaction, config thay đổi làm lịch fail giữ nguyên giờ request, giá không có phụ phí nghỉ. Giữ tests auth/eligibility/luggage/lifecycle.
- [x] Viết local DB tests up/down không sửa old trip; lỗi persist legs rollback trip/stops/pricing; hai create trùng lịch đồng thời chỉ một thành công. Run unit tests trước code; DB dùng URL local riêng và từ chối chạy với URL production.
- [x] Dùng TripRoutingService + buildTripSchedule cho create thay nội suy ratio. Routing/settings lookup trước transaction; bên trong khóa driver profile rồi vehicle bằng pessimistic_write, recheck quyền/phương tiện và schedule conflict bằng cùng EntityManager trước insert. Tất cả writers create dùng cùng thứ tự khóa. Conflict xét ETA cuối đã cộng nghỉ + buffer30, không giữ khóa khi routing.
- [x] Register entity, migration và persist trip/stops/legs/pricing cùng transaction. Gọi lifecycle jobs/events theo cơ chế hiện có sau commit; failure persist không scheduling. Không đổi booking/payment state machine.
- [x] Re-run targeted unit + local DB integration, typecheck; commit `feat(trips): persist waypoint schedules atomically`. Deploy migration/BE trước FE, không tự migrate remote Azure.

## Task 5 — FE contract, draft và lịch derived
**Files FE:** Create `src/__tests__/fixtures/trip-schedule.json`, `src/types/publish-trip.ts`, `src/graphql/queries/settings.queries.ts`, `src/lib/publish-trip-schedule.ts`, `src/__tests__/publish-trip-schedule.test.ts`, `src/__tests__/publish-waypoint-draft.test.tsx`, `src/hooks/use-publish-waypoints.ts`; Modify `src/graphql/queries/routing.queries.ts`, `src/hooks/use-publish-trip.ts`, `src/__tests__/publish-route-invalidation.test.tsx`.
**Produces:** typed PREVIEW_TRIP_ROUTE_QUERY và APP_SETTINGS_QUERY; waypoint actions add/update/remove/move theo id, max 5; routeData giữ exact distanceMeters/durationSeconds/legs. Không thay query computeRoute của tìm chuyến.
- [x] Viết tests draft actions, 6th point blocked, reorder giữ id/giờ đã chọn, invalidation/version khi sửa tọa độ/thứ tự, price/time thay đổi không query route, removed point không sống lại từ callback muộn. Mock Apollo queries theo document để settings không bị nhầm preview.
- [x] Viết pure schedule tests từ fixtures Task 3, seconds precision và qua ngày; error giữ giá trị giờ đã chọn, downstream display không crash và submit bị chặn. Validate list lengths, missing route và settings lỗi.
- [x] Run `npm test -- --runInBand src/__tests__/publish-trip-schedule.test.ts src/__tests__/publish-waypoint-draft.test.tsx src/__tests__/publish-route-invalidation.test.tsx`; xác nhận fail trước implementation.
- [x] Implement typed draft hook và pure schedule. App query field maxStopWaitMinutes, không DB key; chỉ hiển thị default30 trước khi config load, chặn submit/giờ tương tác khi query lỗi, không che backend error bằng hardcoded policy. Route response mới nhất mới set state.
- [x] Re-run tests + `npm run typecheck`, eslint touched files; commit `feat(publish): manage waypoint drafts and schedule previews`.

## Task 6 — Chọn địa chỉ điểm nghỉ và preview trên map
**Files FE:** Create `src/components/publish/publish-waypoint-list.tsx`, `src/hooks/use-publish-location-picker.ts`, `src/__tests__/publish-waypoint-location.test.tsx`; Modify `publish-location-step.tsx`, `publish-route-preview.tsx` trong `src/components/publish/`, `src/components/map/route-map.shared.tsx`, `goong-map.types.ts`, `android-route-marker.tsx`, renderer native nếu cần; Extend `src/__tests__/android-map-markers.test.tsx` và `shared-location-state.test.tsx`.
**Interfaces:** publishing-only editor target origin/destination/waypointId; reuse usePlaceSearch, LocationSuggestionList và MapPickerModal, không sửa draft search. RouteMap thêm optional waypointMarkers với stable id/label/index, mặc định empty.
- [x] Viết tests chọn địa chỉ và map confirm đúng id, cancel không sửa draft, xóa/reorder khi resolvePlace pending không ghi nhầm, max5 UI/BE thống nhất. Map giữ A/B pin nhỏ, điểm nghỉ hiển thị số thứ tự và accessibility “Điểm dừng nghỉ N”; GPS dot riêng.
- [x] Run targeted location/marker tests, xác nhận fail. Implement editor scope publish; selectionVersion + stable ID bỏ stale lookup, tái dùng API và UI primitives hiện có, không copy cả implementation search/picker.
- [x] Render list add/remove/up/down dễ dùng, không cài drag-and-drop dependency. Preview tuyến dùng points/legs mới; chỉ đổi camera/markers khi cần, không route lại do bottom-sheet/giá. Giữ touch target44 và nhãn tiếng Việt.
- [x] Re-run tests, typecheck/lint; commit `feat(publish): edit rest stops and preview their route`.

## Task 7 — Chọn giờ rời và submit lịch đã kiểm tra
**Files FE:** Create `src/components/publish/publish-schedule-step.tsx`, `stop-departure-picker.tsx`, `src/__tests__/publish-schedule-step.test.tsx`, `publish-trip-submit.test.tsx`; Modify `app/(tabs)/publish.tsx`, `src/hooks/use-publish-trip.ts`, `src/graphql/mutations/trip.mutations.ts`, `src/components/publish/vehicle-step.tsx` (chỉ copy giải thích auto duyệt).
**Interfaces:** StopDeparturePicker `visible`, `arrivalIso`, `maxStopWaitMinutes`, `valueIso?: string`, `onConfirm(valueIso?: string)`, `onClose`. undefined chọn đi ngay; timestamp user chọn là ISO đầy đủ ngày/giờ. Không đổi shared TimePickerModal đang dùng ở flow khác.
- [x] Viết tests giới hạn theo ETA và config, qua nửa đêm/date, chọn minute hợp lệ: min=ceil(ETA/60000), max=floor((ETA+limit)/60000). Preset đi ngay giữ ETA chính xác qua omission. Không tự thêm 24h chỉ vì HH:mm nhỏ hơn giờ đến.
- [x] Viết tests đổi khởi hành/tuyến gây giờ rời invalid giữ giá trị và chặn submit; giờ chưa chọn đi theo ETA; wizard back/next giữ draft; ảnh hưởng ETA phía sau. Thay giờ nhiều lần không gọi routing; lỗi submit giữ draft và cho retry, không báo success giả.
- [x] Run targeted schedule/submit tests, xác nhận fail. Extract phần Step4 hiện có vào PublishScheduleStep có trách nhiệm rõ; picker chỉ cho chọn valid timestamp, list minute dùng FlatList để không render 1440 dòng cùng lúc; hiện ngày Việt Nam GMT+7 khi qua ngày.
- [x] Submit waypoints theo thứ tự với plannedDepartureTime chỉ khi user đã chọn; không gửi arrival/duration/geometry snapshot do client tạo. BE config mới có thể reject, hiển thị tiếng Việt yêu cầu kiểm tra lại và refresh settings/preview khi cần, không tự đăng với giờ khác.
- [x] Giữ isInstantBooking như lựa chọn driver; copy giải thích auto áp dụng cho booking hợp lệ dọc tuyến và driver chịu trách nhiệm điểm đón/trả. Không quảng cáo booking dọc tuyến đã hoạt động trong đợt A. Chuyến không điểm nghỉ không regression.
- [x] Re-run tests + typecheck/lint; commit `feat(publish): select bounded stop departures and submit schedules`.

## Task 8 — Nghiệm thu, self-review và bàn giao PR
**Files:** chỉnh regression tests thuộc Task 1-7 nếu phát hiện lỗi; cập nhật dòng nghiệp vụ hiện có trong master context khi implementation thay đổi thực tế, không thêm log kỹ thuật dài.
- [x] BE: chạy targeted settings/routing/schedule/trips/resolver suites và local transaction integration đã nêu, typecheck. FE: chạy suites mới + existing computed-route-preview/publish-route-invalidation/android-map-markers/goong-native-camera, typecheck/lint. Không chạy toàn bộ suite remote Azure.
- [ ] Android dev build: 0/1/5 điểm, thêm/xóa/sắp xếp, mở/cancel picker nhiều lần, back/next, qua ngày, settings custom, offline/route lỗi, config đổi trước submit. Xác nhận tuyến thực sự đi qua các điểm và giờ kết thúc cộng nghỉ. Nếu không có emulator/device, ghi rõ chưa kiểm chứng thay vì claim pass.
- [x] Self-review ba trụ cột: ownership/transaction/concurrency; số request route/cache/render; maintainability/Vietnamese errors. Không dùng nearest stop pair hoặc availableSeats global để tuyên bố đợt B đã đáp ứng.
- [x] Kiểm tra diff/staging để giữ riêng dirty files, generated schema chỉ feature hunks. Chốt commits theo Task; trình bày dependencies và thứ tự migration -> BE -> FE trong PR. Chỉ push khi người dùng yêu cầu.
- [x] Bàn giao kết quả, test evidence và giới hạn đợt A. Bắt đầu brainstorming spec đợt B riêng; không tự triển khai booking nền.

## Self-review của plan
- Coverage: spec 1/3 -> scope & rollout; 4 -> Tasks5-7; 5 -> Tasks2-4; 6 -> Tasks1/3/4/5; 7 -> Tasks2/3/4/7; 8 -> tests từng task + Task8; 9 -> phụ thuộc/đánh đổi.
- Các interfaces dùng chung đúng tên/units: distance mét, duration giây, giờ ISO/Date, settings phút; FE không đổi unit rồi gửi nhầm BE.
- Review Focus đều có test ở task chủ sở hữu. Unknowns của đợt B không được biến thành implementation task giả hoàn chỉnh.
- SettingsModule là tiền đề chưa được code trong repo kiểm tra; executor phải hoàn thành plan đó hoặc dừng công việc phụ thuộc, không viết module settings cạnh tranh.

## Kết quả thực hiện — 11/10/2026
- Task 1-7 và kiểm tra tự động Task 8 đã thực hiện: BE 88 unit tests, PostgreSQL/PostGIS local 4 integration tests; FE 39 tests; typecheck/lint và BE build qua. Android JS export 4969 modules có màn hình tính năng; chưa build APK/Hermes hoặc smoke trên emulator/điện thoại.
- BE commits: 6466a24 settings, c0eea5c routing, d645e57 preview, 4c6d566 persistence, 3183e22 review fixes. FE commits: 89abbcb draft, 45e2d48 editor/map, 94032f1 schedule UI, 742d9a2 policy guard/refactor; 60dd42d kiểm tra số hữu hạn, ed642a6 đồng bộ nghiệp vụ.
- Không chạy migration Azure, không push/merge. Repo chính giữ nguyên WIP; code trong worktree riêng. Khi triển khai: 3 migrations BE -> BE -> FE; FE base có map/GPS branch trước đó. Đợt B và manual Android smoke còn riêng.

## Execution handoff
Review plan trước implementation. Cách thực hiện đã được repo quy định: inline trong chat này với executing-plans, không subagents. Plan này không tự cấp quyền migrate production, merge main hoặc push.
