# Route-bound Waypoints Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline, task-by-task. Không dùng subagent theo AGENTS. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Tài xế xác nhận tuyến trước, chọn điểm nghỉ trong vùng admin quy định và chọn giờ rời trên lịch có tính nghỉ.
**Architecture:** Tuyến gốc có id theo user lưu Redis 24h; PostGIS kiểm tra khoảng cách/cấp corridor; tuyến qua điểm nghỉ tách riêng. FE tái sử dụng wizard/map/schedule, BE giữ transaction/authorization hiện có.
**Tech Stack:** NestJS GraphQL code-first, TypeORM/PostgreSQL PostGIS, Redis hiện có; Expo/React Native Android, MapLibre GeoJSONSource/Layer.
**Spec:** ../specs/2026-10-12-route-bound-waypoints-design.md (đã duyệt).
**Status:** Đã triển khai inline và được người dùng review; người dùng yêu cầu commit/push ngày 12/10/2026. Không tự merge hoặc chạy migration Azure.

## Global Constraints
- Thực hiện inline; commit chỉ sau khi người dùng review và cho phép commit rõ ràng. Không có bước auto-commit trong task.
- Tối đa 5 điểm; maxWaypointDistanceMeters integer 100–5000, mặc định 1000; maxStopWaitMinutes hiện có 1–1440, mặc định 30.
- Tuyến gốc cố định cho mọi điểm; không tin geometry/distance/userId từ client. JWT trước quyền; no background GPS.
- Một baseline active/user, TTL 86400 giây; Redis lỗi không fallback. Không thêm bảng, dependency native, AI/POI, booking hoặc chỉnh itinerary đã đăng.
- UI/error tiếng Việt. Corridor geography theo mét; hỗ trợ Polygon/MultiPolygon. ETA có nghỉ là dự kiến, không bảo đảm thời gian thực tế.
- Android là mục tiêu; giữ tương thích web/iOS nhưng không mở rộng UX. Tắt tiến trình agent khởi động khi hết dùng, giữ nguyên tiến trình user.

## Review Focus
1. Callback map cũ khi A/B đã đổi: không được thêm điểm vào draft mới (Tasks 5–6).
2. Hai request chuẩn bị tuyến về ngược thứ tự: FE không dùng baseline đã bị thay thế; có đường retry rõ ràng (Tasks 3,5).
3. Policy đổi khi picker mở: nạp corridor mới, giữ ghim, khóa xác nhận nếu sai; BE luôn kiểm tra policy hiện tại (Tasks 4,6).
4. Đổi padding bottom sheet: đo đúng tọa độ ghim nhìn thấy, không đo camera center (Task 6).
5. Redis mất kết nối hoặc baseline hết hạn: báo tiếng Việt, giữ draft, không dùng fallback/geometry giả (Tasks 3–5).

## Chuẩn bị và thứ tự file
- BE gốc hiện có WIP docs/schema/scripts, FE có WIP độc lập; không stash/reset/copy đè chúng khi triển khai.
- Tạo nhánh feat/route-bound-waypoints cho BE/FE trong worktree riêng, bắt đầu từ origin/feat/trip-waypoints-schedule-pr (đã gồm nullable fix). Copy spec/plan mới vào worktree, chưa commit. Không cherry-pick commit thiết kế để tự tạo commit mới khi chưa cho phép.
- BE worktree dưới visualization root; FE ưu tiên cùng ổ D trong thư mục test được git/Jest ignore để Metro bundle đủ screens. node_modules dùng dependencies hiện có. .env riêng không commit/in log.
- Các file mới maps/ baseline/spatial riêng trách nhiệm; không dồn resolver/service lớn. Frontend hook baseline, helper geometry và editor/map layer riêng; tái sử dụng picker giờ.

### Task 1 — Settings contract và migration
**Files BE:** settings.registry.ts, dto/app-settings.dto.ts, dto/update-system-settings.input.ts; tests registry/service; migration 1791763200000-AddWaypointDistanceSetting.ts.
**Interfaces:** AppSettings.maxWaypointDistanceMeters: number; registry key trip.max_waypoint_distance_meters. Các field cũ không đổi; admin update dùng khóa transaction hiện có.
- [x] Thêm regression: missing row -> 1000; 100/5000 hợp lệ; 99/5001/1.5/null/NaN/hỏng string bị từ chối. Ví dụ `expect(resolveSettings([]).maxWaypointDistanceMeters).toBe(1000)`.
- [x] Chạy `npm test -- --runInBand --runTestsByPath src/modules/settings/settings.registry.spec.ts src/modules/settings/settings.service.spec.ts`; thấy test mới fail trước sửa.
- [x] Bổ sung registry/GraphQL DTO và migration INSERT ON CONFLICT DO NOTHING. Down không xóa policy admin. Settings corrupt vẫn lỗi tiếng Việt.
- [x] Chạy lại tests, xác minh PASS. Giữ diff chưa commit cho review.

### Task 2 — RouteProximityService kiểm tra địa lý
**Create BE:** maps/route-proximity.service.ts, maps/route-proximity.service.spec.ts; test/route-proximity.integration-spec.ts và local integration config nếu cần.
**Interfaces:** `buildAllowedArea(line: LineString, limitMeters: number): Promise<string>` trả GeoJSON Feature geometry Polygon/MultiPolygon; `validateWaypoints(line: LineString, points: LatLngInput[], limitMeters: number): Promise<void>` lỗi BadRequest tiếng Việt gồm số điểm/khoảng cách. Không trả SQL/raw exception.
- [x] Test local PostGIS: điểm ở giữa đoạn dài được chấp nhận dù xa vertices; đúng 1000 m cho phép, ngoài 1000 m từ chối. Dùng ST_Project để tạo fixture có mét chính xác; không assert trên tọa độ làm tròn.
- [x] Chạy config integration chỉ tới container localhost được tạo cho task; thiếu URL local thì fail, tuyệt đối không dùng .env Azure. Test polygon/multipolygon và line sai; thấy fail trước implementation.
- [x] Implement SQL tham số hóa: một batch tối đa 5 điểm qua ST_DWithin/ST_Distance geography; corridor ST_Buffer geography -> geometry -> GeoJSON. Kiểm tra finite/ranges/LineString >=2 points trước SQL, không giữ lock chuyến.
- [x] Tests PASS, rollback/cleanup local fixtures. Mock chứng minh một query kiểm tra cho tối đa 5 điểm, không loop query từng điểm. Không truy vấn danh sách trips.

### Task 3 — Baseline cache có ownership, TTL và giới hạn
**Create BE:** maps/trip-baseline.types.ts, maps/dto/prepare-trip-baseline.input.ts (validated origin/destination), maps/trip-baseline.service.ts + spec. Modify core/redis/redis.service.ts + targeted tests; maps.module.ts.
**Types:** `TripBaselineRecord { id: string; ownerId: string; origin: LatLngInput; destination: LatLngInput; expiresAt: string; route: ComputedRoute }`; `TripBaselineView` gồm baselineRouteId/expiresAt/route/maxWaypointDistanceMeters/allowedAreaGeoJson.
**Interfaces:** RedisService `getJsonStrict<T>(key): Promise<T|null>`, `setJsonStrict(key,value,ttlSeconds): Promise<void>`; TripBaselineService `prepare(userId,input: PrepareTripBaselineInput): Promise<TripBaselineView>`, `resolve(userId,id,origin,destination): Promise<TripBaselineRecord>`, `getView(userId,id): Promise<TripBaselineView>`.
- [x] Test strict Redis unavailable/reject/invalid JSON -> error, không in-memory fallback; OTP cũ giữ nguyên hành vi. Test prepare UUID/user endpoints/expiresAt 24h, key `trip-baseline:${userId}`, một bản active thay bản trước.
- [x] Test cross-user/id khác, expired (fake clock), mismatched endpoints bị từ chối; getView không kéo dài expiresAt. Hai prepare ngược thứ tự phải cho client recover baseline bị thay thế, không giả định request cuối bắt đầu luôn thắng.
- [x] Chạy tests -> FAIL; implement strict methods và cache. Khi resolve kiểm tra timestamp/id/owner/endpoints; không tin TypeScript generic là runtime validation.
- [x] Tái sử dụng RoutingService exact-coordinate/car cache; getView lấy policy hiện tại. Cache corridor theo baseline id + limit, TTL không vượt thời gian còn lại; không ghi lại active baseline khi cache corridor để tránh overwrite bản mới.
- [x] Chạy tests -> PASS; MapsModule export services. Lỗi storage mask tiếng Việt tại service; không log user location/reference.

### Task 4 — GraphQL và tạo/preview có ràng buộc tuyến
**Create BE:** maps/dto/trip-baseline.dto.ts, maps/trip-baseline.resolver.ts + spec. Modify maps.module.ts; trips dto preview/create; trip-preview.service.ts, trips.resolver.ts, trips.service.ts; các manual constructors/tests; schema.gql.
**Interfaces:** queries JWT `prepareTripBaseline(input: PrepareTripBaselineInput!)`, `tripBaseline(baselineRouteId: ID!)`; DTO input chỉ origin/destination. `baselineRouteId?: string` trên preview/create; preview service chuyển sang `preview(userId: string, input)` lấy id từ CurrentUser.
- [x] Regression GraphQL/resolver: lấy user JWT, không client userId; optional baseline bảo toàn client cũ không waypoint. Với waypoint thiếu baseline/cross-user/outside corridor -> reject trước multi-leg Directions và transaction save.
- [x] Test policy hiện tại 500 m từ chối điểm 800 m dù draft trước là 1000 m; điểm gần tuyến vòng nhưng xa tuyến gốc bị từ chối. Không sửa trip đã đăng.
- [x] Chạy targeted tests FAIL; implement resolve + validate với một settings snapshot/request, rồi routing/schedule hiện có. Không waypoint + baseline hợp lệ tái sử dụng route đó; không waypoint + không baseline giữ đường legacy. Guard/lock/recheck sau routing vẫn giữ nguyên.
- [x] Tests PASS; generate schema trong scratch, chỉ đưa field liên quan vào tracked schema, tránh format cả file. Regression nullable radius từ nhánh PR phải còn pass. Unit constructors cập nhật đúng Queue/DI positions.
- [x] Query/mutation DTO validation chặn null/id rỗng, >5 điểm. Không thêm mutation cập nhật itinerary sau create. Integration rollback/concurrent create cũ chạy local khi thay service constructor.

### Task 5 — FE tách xác nhận tuyến và draft điểm nghỉ
**Create FE:** hooks/use-publish-baseline.ts + tests; modify types/publish-trip.ts, graphql/queries/routing.queries.ts, settings.queries.ts, hooks/use-publish-trip.ts, use-publish-waypoints.ts; publish-location-step.tsx.
**Interfaces:** `PublishBaseline` mirror TripBaselineView; hook `usePublishBaseline()` trả baseline/status/confirmed/error cùng `prepare(origin,destination)`, `confirm()`, `invalidate()`, `refreshPolicy()`. status idle/loading/ready/expired/error. `isConfirmed` chỉ true với geometry/id/endpoints hiện hành.
- [x] Test không confirmed -> add handler không thêm, chuẩn bị chưa đồng nghĩa xác nhận. Request cũ, A/B đổi lúc đang chọn, duplicate confirm, expired giữ locations/selected times.
- [x] Test state separate: thêm điểm chỉ invalid tuyến đi qua điểm, không mất baseline; đổi A/B mất confirm; đổi giờ/giá không gọi Directions. Retry request baseline không xóa draft.
- [x] Chạy tests FAIL; implement version + endpoint guard, hợp đồng queries và màn bước 2 ngày/giờ + xem/xác nhận tuyến. Max5 giữ nguyên; không tự tạo fake polyline/settings fallback để cho đăng.
- [x] Confirm gọi tripBaseline(id) xác minh baseline còn active và lấy policy hiện tại trước mở editor; request bị thay thế có retry xác nhận tuyến, không giữ nút thêm enabled.
- [x] Chạy tests PASS; validate gql documents against BE schema. Submit gửi baselineRouteId cùng các tọa độ/giờ đã chọn, không geometry/ETA/userId.

### Task 6 — Picker có tuyến, corridor và phản hồi trực tiếp
**Create FE:** lib/route-proximity.ts + tests, components/map/route-corridor-layer.native.tsx, hooks/use-waypoint-map-picker.ts + tests. Modify map types/map native/map-picker-modal.shared.tsx hoặc tạo waypoint-map-picker.tsx riêng; publish-location-picker hook.
**Interfaces:** `nearestRoutePoint(point: GoongCoordinate, route: readonly GoongCoordinate[]): { point: GoongCoordinate; distanceMeters: number }`; `WaypointRouteContext { baselineRouteId; points; allowedAreaGeoJson; maxWaypointDistanceMeters; markers }`. Props optional trên picker không thay flow A/B/search hiện có.
- [x] Pure tests đo tới segment giữa vertices, tuyến gấp khúc, điểm trùng, invalid coords; native layer test Polygon/MultiPolygon, source id ổn định và không remount map do panel.
- [x] UI test pin theo frame.anchor/padding (14/50/90), ngoài vùng khóa confirm, pan vẫn được; camera idle chốt đúng tọa độ, autocomplete dùng cùng validate. Callback cũ sau endpoint đổi bị bỏ. `expect(directionsMock).not.toHaveBeenCalled()` sau nhiều camera moves.
- [x] Chạy tests FAIL; implement route/corridor/numbered pins/nét đứt và trạng thái ghim theo spec. Đo/throttle local; chỉ reverse geocode sau idle, không query DB/route theo frame. Reject corrupted GeoJSON tiếng Việt.
- [x] Policy refresh đổi corridor và max limit đồng thời (version guard), giữ pin; khi loading/error khóa confirm. Redis/expired chuyển xác nhận lại baseline, giữ draft.
- [x] Tests PASS; giữ GPS/nav/sheet/control behavior hiện có. FE distance là ước lượng, server preview validation quyết định cuối; không sửa tọa độ tự động hoặc nhận ngoài giới hạn.

### Task 7 — Chọn giờ rời ngay trong bước điểm nghỉ và review cuối
**Modify FE:** publish-route-preview.tsx hoặc extract publish-waypoint-editor.tsx; publish-schedule-step.tsx, publish-schedule-waypoint-row.tsx; reuse stop-departure-picker.tsx và lib/publish-trip-schedule.ts; app/(tabs)/publish.tsx nếu cần wiring.
**Interfaces:** editor dùng waypoint id + schedule.stops[index+1] + setWaypointDeparture(id,iso|undefined); không thêm công thức lịch khác. Undefined nghĩa lựa chọn hiển thị “Đi tiếp ngay khi đến”.
- [x] Test thêm điểm -> routing xong -> thấy ETA/nút “Chọn giờ rời”; loading/error không chọn/đăng. A 08:00, đến 08:30, rời 08:45, leg cuối 45 phút -> C 09:30.
- [x] Test đổi giờ/tuyến/thứ tự làm departure cũ sai: giữ giá trị, hiện lỗi, block submit; delete point giữ times các id còn lại. Midnight hiển thị đủ ngày; không wrap HH:mm.
- [x] Chạy tests FAIL; implement nội dung step3/4, tái sử dụng bounds minute rounding và default exact ETA. Step4 review đầy đủ/ghi chú/submit mutex, không mở thêm điểm sau success.
- [x] Tests PASS; không thay công thức chi phí, vai trò rest stop hoặc tự động duyệt booking. Comment rõ chỗ giữ baseline vs actual route và giờ nghỉ truyền ETA.

### Task 8 — Kiểm tra cuối và bàn giao để review
- [x] Self-review ownership/id/TTL/policy/geometry, locks/rollback/SQL binding; query per action và render/pan performance. Kiểm tra lại 5 Review Focus bằng tests tương ứng.
- [x] Chạy targeted BE/FE suites đã thay, BE `npx tsc --noEmit` + `npm run build`; FE `npm run typecheck` + touched-file eslint; validate FE gql documents. Không full-suite Azure, không khẳng định pass từ kết quả cũ.
- [x] Chạy local PostGIS integration có geometry/rollback và seed up/down; dọn container test mình tạo sau dùng, không đụng database Azure. Migration cloud là bước riêng cần authorization.
- [ ] Android JS bundle từ worktree cùng ổ D; device smoke nếu adb/device thực sự truy cập được. Nếu không có device ghi rõ chưa xác minh, không tạo giả screenshot/test result.
- [x] Kiểm tra stop mọi process agent tạo; không dừng BE/Metro user. `git diff --check`, source roots WIP giữ nguyên, chỉ business docs chính được cập nhật.
- [x] Bàn giao diff/files/results cho người dùng review. Dừng trước commit. Chỉ sau cho phép commit mới chia commit settings/baseline/API/map/wizard; push/PR/merge cần yêu cầu riêng. BE deploy trước FE; migration mới chưa áp dụng tự động.

## Kết quả thực hiện 12/10/2026
- Automated: 107 unit BE liên quan (105 của lượt tổng + 2 regression cache mới), 40 tests FE liên quan và 8 PostGIS integration local pass; native camera regression 11 tests cũng pass. BE build, FE/BE typecheck, touched-file lint và 9 gql documents pass.
- Android JS export cuối: 4976 modules, 16MB, không bytecode; không phải APK/device smoke.
- Emulator truy cập qua ADB server có sẵn nhưng đang giữ draft 2 điểm nghỉ của người dùng trên code cũ. Không reload/ghi đè phiên đó; smoke bản mới để người dùng chạy sau review. Checkbox Android tổng vẫn để trống vì phần device chưa xác minh.
- Migration mới chỉ seed trip.max_waypoint_distance_meters; chưa chạy Azure. Default1000 m vẫn được BE áp dụng khi thiếu dòng.
- Docker local test đã dọn; không server/Metro agent chạy ngầm, giữ tiến trình người dùng. Không commit/push/merge.
- Cache corridor đổi sang key theo owner và tag baseline id+limit để giữ số key cố định; vẫn phân biệt đúng tuyến/policy, không phục hồi reference cũ.
