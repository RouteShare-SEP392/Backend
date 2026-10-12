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
- **Modular Monolith + Event-Driven**: The backend is a Modular Monolith with an Event-Driven internal architecture built with NestJS + GraphQL (Code-First) + TypeORM + PostgreSQL (Azure Flexible Server). Domain/application events (e.g., BookingApproved, PaymentReleased, SosTriggered) are emitted for asynchronous side effects (notifications, audit, wallet) without splitting into microservices.
- **NO Microservices**: Do NOT split the backend into independent microservices simply because the architecture is event-driven.
- **Event-Driven Scope (NO Events for Pure CRUD)**: Domain events MUST ONLY be used for meaningful business milestones and asynchronous side effects (e.g., notifications, audit logs, wallet transactions, emergency alerts). Never emit events for simple synchronous CRUD operations or queries (e.g., fetching a user, updating basic profile fields, simple reads/writes). Basic CRUD remains strictly synchronous.
- **GraphQL Layering**:
  - Resolvers ONLY handle request translation, context extraction, and calling services.
  - Business logic MUST live in Services or dedicated Domain Engines (`CostSharingEngine`, `RouteMatchingEngine`).
- **Security & Authorization**:
  - Never trust client-supplied `userId` for user-owned mutations/queries; always derive user from `@CurrentUser()` via verified JWT Bearer token context.
  - Authentication (Passport JWT Guard) must precede Authorization (RolesGuard: `ADMIN`, `USER`).
- **Native Phone & Password Authentication Invariant**:
  - Independent NestJS + Passport JWT authentication system (NO Clerk dependency).
  - Primary identifier is `phone` (unique, not null). Registration and password reset use SMS OTP stored in Redis (5-minute TTL).
  - Passwords hashed with bcrypt with minimum 8 characters (`minLength >= 8`).
  - System roles are strictly `ADMIN` and `USER`. Driver eligibility is derived from `driver_profiles` and approved verifications.
- **UI Localization & Error Message Invariant**:
  - 100% of UI strings, labels, placeholders, and error messages MUST be in Vietnamese.
  - Raw English errors from third-party services (Azure, Apollo GraphQL, TypeORM) MUST NEVER be surfaced directly to the user. They MUST pass through a translation layer to present clear, polite, and actionable Vietnamese.
- **Dynamic Seat Reservation & Concurrency Invariant**:
  - Seat reservations MUST run inside database transactions using pessimistic locking on the trip record (`SELECT * FROM trips WHERE id = $tripId FOR UPDATE`).
  - Prevent overselling by verifying `SUM(seats_booked) + requested_seats <= trips.total_seats_offered` on every overlapping leg.
  - Booking status (`PENDING`, `CONFIRMED`, `REJECTED`, `CANCELLED`, `COMPLETED`, `EXPIRED`), Trip status (`DRAFT`, `PUBLISHED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `EXPIRED`), and Payment status (`PENDING`, `PAID`, `PARTIALLY_REFUNDED`, `REFUNDED`, `FAILED`, `CANCELLED`) must be tracked in distinct state machines.
- **Trip Lifecycle Stakeholder Notification Invariant**:
  - Every state transition of a Trip (`PUBLISHED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `EXPIRED`) MUST emit a corresponding domain event to notify all relevant parties (driver and any booked passengers).
  - When transitioning to `EXPIRED` (due to no bookings after the 15-minute departure grace period): the Driver MUST receive a notification confirming the trip has expired.
  - When transitioning to `CANCELLED` (due to driver cancellation or driver no-show): the Driver receives appropriate penalty/warning notices, and all booked Passengers MUST receive urgent cancellation notifications along with suggested alternative trips.
- **Push Notification Token & Multicast Invariant**:
  - Store push tokens in `user_push_tokens` (unique per device token). When user B logs into device X, re-assign token X to user B to prevent cross-account notification leakage.
  - Multicast batching via Firebase Admin SDK with automatic pruning for unregistered/stale tokens (`messaging/registration-token-not-registered`).
- **Stop-Based Overlap & Spatial PostGIS Invariant**:
  - Passenger search MUST use native PostGIS `ST_DWithin` on `trip_stops.location::geography` with `pickup_stop.sequence_order < dropoff_stop.sequence_order` and time window matching against `pickup_stop.planned_arrival_time`. Never load full trip lists into Node.js RAM to filter with JavaScript loops.
  - Search radius default is 5km, capped at 5km maximum ceiling (`MAX_SEARCH_RADIUS_KM = 5`).
  - Waypoints support: `CreateTripInput` accepts optional 1..N intermediate waypoints with sequence orders assigned incrementally between Origin (0) and Destination (N+1).
  - Anti-Double-Booking / Schedule Conflict: Trip creation MUST strictly reject overlapping trips for the same driver or vehicle within a 30-minute buffer (`SCHEDULE_CONFLICT_BUFFER_MINUTES = 30`).
  - Legal Stopping Responsibility: Driver is responsible for legal and safe stopping points in accordance with Vietnam Traffic Law (prohibiting pickup/dropoff on motorway lanes).

## 4. Engineering Discipline
- Follow **YAGNI**, **DRY**, **KISS**. Use Redis for OTP caching and BullMQ for recurring trip generation. Do not prematurely introduce Kafka or microservices.
- Follow **TDD / Test Verification**: Unit tests are required for matching logic, cost allocation, state transitions, and authorization guards before declaring a task done.

## 5. Production-Ready Standards (Mandatory Enforcement)
Every agent modifying this repository MUST ensure the following production-grade practices are enforced in code:

1. **Environment & Configuration Hardening**:
   - Environment variables MUST be validated at startup using schema validation (e.g., Joi or Zod).
   - The application MUST fail fast and abort startup if any required environment variable (e.g., `DATABASE_URL`, `JWT_SECRET`) is missing or invalid.
2. **Data Integrity & Concurrency Control**:
   - Concurrent bookings MUST use database transactions with locking (`Pessimistic Write` or atomic decrement with checks) to prevent race conditions where `availableSeats < 0`.
   - Never enable `synchronize: true` in production configuration. Database schema evolution MUST strictly use TypeORM Migrations.
   - Separate state machines: Trip status (`DRAFT`, `PUBLISHED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`), Booking status (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `COMPLETED`), and Payment status (`PENDING`, `HELD`, `RELEASED`, `REFUNDED`) must never be conflated into a single field.
3. **Zero-Trust Security & Error Masking**:
   - Global validation pipe MUST enforce `{ whitelist: true, forbidNonWhitelisted: true, transform: true }` to reject unwhitelisted payload properties.
   - Never leak database connection strings, raw SQL queries, stack traces, or internal exceptions in GraphQL responses to the client. Use a global GraphQL exception formatting filter.
   - Sensitive PII (identity documents, driver's license numbers, real-time GPS locations) MUST be protected with strict ownership and authorization checks.
4. **Query Performance & N+1 Prevention**:
   - Nested GraphQL relations (e.g., Trip -> Stops, Trip -> Bookings) MUST use DataLoader or optimized batch queries to prevent N+1 query cascades.
5. **Structured Logging & Health Monitoring**:
   - Use structured logging (JSON) with timestamps, context, correlation IDs, and execution latency.
   - Provide a health check endpoint via `@nestjs/terminus` (database connection, memory thresholds) for container orchestration and uptime monitoring.
6. **Production Containerization**:
   - Dockerfile MUST use multi-stage builds (compile stage vs. runner stage) running as a non-root user to minimize attack surface and image size.

## 6. Dynamic Rule Encoding & Consistency Invariant (Mandatory Persistence)
- **Automatic Rule Persistence**: Whenever the user explicitly instructs the AI to "remember", "ensure", "guarantee", or changes any technical/business constraint, the AI MUST NOT treat it as temporary chat memory.
- **Immediate File Persistence**: The AI MUST immediately write and encode the new rule directly into:
  1. `AGENTS.md` (root & `Backend/AGENTS.md`)
  2. `ROUTESHARE_MASTER_CONTEXT.md` (root & `Backend/ROUTESHARE_MASTER_CONTEXT.md`)
- This guarantees 100% consistency across all future chat sessions, team members, and any AI assistant operating in this codebase.

## 7. Critical Thinking & Explicit Trade-Off Analysis (Tech Lead Persona)
- **No Sycophancy / "Yes-Man" Behavior**: The AI MUST NEVER blindly agree with proposals without analyzing edge cases, potential failures, and operational burdens.
- **Mandatory Trade-Off Evaluation**: For every architectural, technical, or business proposal, the AI MUST explicitly present:
  1. Pros vs. Cons.
  2. Implementation Complexity vs. Value Delivered.
  3. Risk to Timeline (Academic Capstone deadline: 03/2027, team of 4-5 students).
  4. Alternative approaches and why one is favored over another.
- **Challenge Over-Engineering**: Actively question unnecessary dependencies, premature optimizations, and complex cloud services (e.g., Azure Service Bus/Event Grid vs. NestJS in-memory EventEmitter for MVP).

## 8. High-Velocity Pair-Programming Invariants (Speed & Lean Execution)
- **Immediate Direct Response (No Wandering)**: Focus directly on the user's core intent. Read only the specific target file(s) needed for modification instead of scanning the entire codebase.
- **Inline Execution Only (Zero Subagent Overhead)**: Do NOT spawn background subagents for normal interactive tasks. Always execute edits, creations, and commands directly (Inline) within the current conversation session for instant feedback.
- **Lean Test Discipline (No Heavy Suite Spams)**: Do NOT run full Jest test suites touching remote Azure PostgreSQL for minor logic tweaks, single-file fixes, or UI changes. Only run full test suites during major workflow completions, core domain engine refactors, or before production commits.

## 9. Rigorous Peer & Self Code Review Invariant (Vulnerabilities, Bottlenecks & Quality Assessment)
- **Review Mindset**: Every code inspection, modification, or proposed implementation MUST apply rigorous peer review and self-review standards.
- **Three Core Evaluation Pillars**:
  1. **Lỗ hổng (Vulnerabilities & Security/State Flaws)**: Identify race conditions in seat booking/wallet transactions, authorization/ownership bypass (never trust client `userId`), missing input validations, state machine discrepancies, broken transaction rollbacks, and PII/credential leaks.
  2. **Nút thắt cổ chai (Bottlenecks & Performance Pitfalls)**: Detect N+1 queries in GraphQL resolvers/relations, unindexed database columns, long pessimistic lock durations (`FOR UPDATE`), synchronous blocking of the Node.js event loop, and React Native render cascades.
  3. **Điểm mạnh & Điểm yếu (Strengths & Weaknesses)**: Evaluate architectural alignment with the Modular Monolith & Domain Engines, clean separation of concerns, maintainability, technical debt, and 100% Vietnamese error masking compliance.
- **Review Output Standards**: Categorize findings by severity (`Critical`, `Important`, `Minor`), pinpoint precise `file:line` locations, explain the concrete impact ("Why it matters"), acknowledge well-built patterns, and provide actionable remediation.

<!-- CODEGRAPH_START -->
## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely — indexing is the user's decision.
<!-- CODEGRAPH_END -->

## Lifecycle/Notification Integrity — 08/10/2026
- Trip state and driver violation writes must share a database transaction; push events are dispatched only after commit. Driver strike increments require a profile write lock and deduplication by trip/type.
- Strike three revokes driver approval until admin review; a temporary suspension alone is insufficient.
- Push token registration uses atomic upsert; logout deletes only the authenticated user's token.
- Until booking cancellation and passenger lookup are implemented, booked-trip no-show jobs must fail visibly without cancelling the trip or penalizing the driver. Never claim a refund was completed without an actual payment/refund result.

- Hồ sơ/KYC: tuân thủ mục "Profile and KYC media security" trong ROUTESHARE_MASTER_CONTEXT.md.

## Điều hướng Đăng chuyến từ Trang chủ — 10/10/2026
- Nút Đăng chuyến ở Trang chủ mở /(tabs)/publish khi isDriverApproved là true; khi chưa được duyệt mở /driver-profile. Tái sử dụng trạng thái Me trong Apollo cache/phiên đăng nhập; BE vẫn kiểm tra quyền tạo chuyến.

## Shared Goong maps and location UX — 10/10/2026
- Android dev client and web use Goong for trip search and publishing, including route preview and map picker; no silent Mapbox/Google provider fallback in these flows.
- Publishing step 2 shares search's address editing/suggestions and confirmed map picking; publishing draft and search filters remain separate.
- Full-screen Goong preview/picker use draggable information panels at 14%/50%/90% (default 50%); camera padding follows settled panel height without remounting the map.
- GPS permission is requested only on the current-location button; denial permits manual picking. No background tracking.
- Client map tiles key is EXPO_PUBLIC_GOONG_MAPTILES_KEY, server Places/Direction key is GOONG_API_KEY; never expose the server key. Missing map configuration/network failures show Vietnamese messages and retry.
- Reuse computed publishing route; panel/price changes do not request routing. Changing an endpoint invalidates preview and stale responses. Existing fares, authorization, trip creation and DB schema remain unchanged.
- Android Goong picker: use a hardware-accelerated native Modal without competing entry animations; mount the shared bottom sheet at its initial snap point without animation. At 90% expansion hide the floating header and reduce top camera padding to keep the remaining map strip clear. Verify repeated picker opening/cancellation and step 4/back on the emulator.
## Feature branch rollout — 11/10/2026
- Implement planned features on feat/* branches, split commits by verifiable changes, and document dependencies/merge order. Keep unrelated dirty-workspace edits separate; prepare Goong stages for incremental merging into main rather than automatically merging them.

## System config đợt 1 — 11/10/2026
- BE quản lý 4 tham số: giá sàn/trần, bán kính tìm mặc định và thời gian khởi hành tối thiểu. App/admin dùng field GraphQL cố định; key và mặc định quản lý tập trung tại BE.
- Thiếu dòng cấu hình dùng mặc định: 800đ, 2.500đ, 5km, 15 phút. Cấu hình không hợp lệ/lỗi database phải báo lỗi, không fallback. Giá sàn không vượt giá trần; trần tìm kiếm cố định 5km.
- Chính sách mới áp dụng tạo/tìm chuyến mới, không sửa giá/lịch chuyến đã đăng. Bỏ qua radius dùng cấu hình; radius chọn rõ ràng vẫn chịu trần 5km. Admin cập nhật có phân quyền và transaction. Thời gian khởi hành tối thiểu cho phép cấu hình 1–1.440 phút.

## Yêu cầu điểm dừng và lịch trình — 11/10/2026 (đang thiết kế)
- Đã chốt chế độ duyệt: tài xế bật tự động duyệt thì mọi booking đáp ứng điều kiện tuyến, thời gian, ghế và các điều kiện đặt chỗ được duyệt tự động, kể cả điểm đón/trả khách tự chọn dọc tuyến. Tài xế chịu trách nhiệm khả năng dừng đón/trả; không thêm bước duyệt địa điểm riêng hoặc giới hạn tự động duyệt vào mốc tài xế đã đăng. Chế độ thủ công: tài xế xem trước booking và duyệt/từ chối.
- Điểm dừng tài xế lên lịch chỉ là nơi ghé/nghỉ tùy chọn; không phải danh sách điểm đón/trả bắt buộc, không quyết định chế độ duyệt booking. Việc dừng vẫn phải được phản ánh trong giờ xe dự kiến đi qua các vị trí phía sau và giờ kết thúc chuyến.

- Điểm dừng tài xế thêm là mốc lịch trình tùy chọn, không giới hạn toàn bộ nơi đón/trả khách. Yêu cầu sản phẩm cho phép hành khách chọn vị trí dọc tuyến có thể dừng hợp lệ; không mặc nhiên coi mọi tọa độ trên polyline là nơi dừng hợp lệ. Thiết kế kỹ thuật ghép chuyến, giữ ghế và chia chi phí dọc tuyến chưa hoàn tất; hiện code vẫn ghép theo các trip_stops.
- Hệ thống tính giờ đến dự kiến từng điểm dừng. Tài xế chọn giờ rời điểm dừng, không nhập số phút dừng; giờ rời không trước giờ đến và không sau giờ đến quá giới hạn system config, mặc định 30 phút mỗi điểm. Giá trị 30 phút này không phải buffer chống trùng lịch.
- Đã duyệt thiết kế đợt A: tối đa 5 điểm nghỉ; maxStopWaitMinutes là số nguyên 1..1440, mặc định 30. Giữ giờ rời đã chọn khi còn hợp lệ; nếu tuyến/ETA thay đổi làm giờ rời sai thì chặn đăng và yêu cầu chọn lại, không tự đổi giờ hẹn. Admin đổi giới hạn không tự sửa chuyến đã đăng. Đợt B matching/booking dọc tuyến cần thiết kế kỹ thuật riêng; đợt A đã triển khai trên nhánh feat/trip-waypoints-schedule, chưa merge; đợt B chưa triển khai.
- Làm rõ đã thống nhất: hệ thống kiểm tra sự phù hợp tuyến/chiều đi và tính thời gian, ghế, giá; không tự xác nhận tính hợp pháp của nơi dừng. Tài xế chịu trách nhiệm xác nhận nơi đón/trả an toàn, hợp lệ và trao đổi vị trí thay thế khi cần. Giới hạn giờ rời áp dụng mốc dừng tài xế lên lịch, không tự áp dụng mọi lần đón/trả khách.


## Minh bạch lịch nghỉ cho hành khách — đã xác nhận 12/10/2026
- Trước khi xác nhận đặt chỗ và khi xem booking, hành khách phải thấy tất cả điểm nghỉ tài xế đã lên lịch trong chặng mình đi, theo thứ tự, gồm vị trí/tên, giờ đến, giờ rời và thời gian nghỉ dự kiến. Không chỉ hiển thị điểm đón/trả.
- Giờ đến điểm trả khách phải tính đủ thời gian di chuyển và các khoảng nghỉ ảnh hưởng trước điểm trả; chỉ các khoảng nghỉ từ lúc đón đến lúc trả mới tính vào thời lượng hành khách ngồi trên chuyến. Khoảng nghỉ trước điểm đón ảnh hưởng giờ đón; khoảng nghỉ sau điểm trả không ảnh hưởng giờ đến của khách.
- FE dùng lịch đã lưu do BE trả về; không bỏ thời gian nghỉ hoặc cộng hai lần. Ví dụ A 08:00, đi A–B 30 phút, nghỉ B 15 phút, đi B–C 45 phút: đến B 08:30, rời B 08:45, đến C 09:30.
- ETA là thời gian dự kiến có tính nghỉ, không cam kết thời gian đến thực tế tuyệt đối. Chưa có thiết kế cập nhật ETA thời gian thực hoặc sửa lịch sau booking trong phạm vi này.
- Trạng thái triển khai: đợt A có engine tính lịch và lưu giờ đến/rời; luồng booking và hiển thị lịch nghỉ theo chặng hành khách chưa triển khai, phải kiểm thử các trường hợp trên trước khi tuyên bố hoàn tất.


## Tiến trình chạy thử — 12/10/2026
- Người dùng tự chạy FE/BE. Agent phải tắt các server/build watcher do mình khởi động khi không còn dùng hoặc kết thúc kiểm tra; xác minh đúng tiến trình trước khi dừng, không tắt tiến trình người dùng tự chạy.


## Điểm nghỉ gần tuyến — yêu cầu 12/10/2026
- Tài xế xác nhận tuyến A–B trước khi thêm điểm nghỉ. Admin cấu hình khoảng cách tối đa từ điểm nghỉ tới vị trí gần nhất trên tuyến đã xác nhận; mặc định 1 km. Đây là khoảng cách tới đường tuyến, không phải khoảng cách tới điểm xuất phát/đích hoặc quãng đường xe phải vòng thêm.
- Map chọn điểm nghỉ phải hiển thị tuyến tham chiếu và phản hồi trực quan ngay về vùng được phép/độ lệch của vị trí đang chọn, tránh chỉ báo lỗi sau khi xác nhận. FE hỗ trợ chọn; BE vẫn kiểm tra ràng buộc khi nhận request.
- Đã duyệt luồng: tuyến gốc A–B cố định cho mọi điểm nghỉ; tuyến qua điểm nghỉ tính ETA thực tế. Map hiện vùng hợp lệ, khóa xác nhận ngoài vùng; chọn giờ rời rõ ràng sau thêm điểm. Đổi A/B phải xác nhận lại và kiểm tra draft. Thiết kế và kế hoạch đã duyệt; code khắc phục đã triển khai để review trên feat/route-bound-waypoints trong worktree riêng, chưa commit/push. Thư mục gốc và app đang chạy chưa tự đổi sang code mới.


## Phạm vi và chốt lịch khi đăng chuyến — 12/10/2026
- Đợt khắc phục điểm nghỉ hiện tại chỉ làm luồng tài xế tạo chuyến; chọn điểm nghỉ làm điểm đón của hành khách để lại luồng booking sau.
- Mọi bổ sung điểm nghỉ và lựa chọn giờ rời phải hoàn tất trong bản nháp trước khi đăng. Sau khi tạo chuyến thành công, tài xế không được bổ sung điểm nghỉ hoặc nội dung lịch trình mới vào chuyến đã tạo. Không tự diễn giải quy tắc này thành cấm hủy chuyến theo nghiệp vụ hiện có.


## Gợi ý điểm nghỉ — phạm vi 12/10/2026
- Đã đồng ý để gợi ý địa điểm nghỉ tự động sang đợt sau, không thêm AI hoặc API tìm POI trong đợt khắc phục hiện tại.
- Đợt này tập trung xác nhận tuyến trước khi thêm điểm nghỉ, map hiển thị tuyến/vùng chọn theo giới hạn admin mặc định 1 km, phản hồi hợp lệ ngay và chọn giờ rời rõ ràng. Tài xế tự tìm địa chỉ hoặc chọn trên map.


## Review trước commit — 12/10/2026
- Chuẩn bị thay đổi và kiểm tra, cho người dùng review trước; chỉ commit khi người dùng xác nhận rõ cho phép commit. Duyệt ý tưởng, thiết kế hoặc kế hoạch không tự cấp quyền commit, push hoặc merge. Không tự amend, squash hay bỏ commit hiện có.
- Thiết kế docs/superpowers/specs/2026-10-12-route-bound-waypoints-design.md đã được duyệt. Lập kế hoạch triển khai inline để review; chưa triển khai hoặc commit kế hoạch.


## UI đăng chuyến 5 bước — đã duyệt 12/10/2026
- Luồng FE: 1 xe/ghế/hành lý; 2 A/B và ngày/giờ; 3 xem và xác nhận tuyến gốc trước khi thêm điểm nghỉ, chọn vị trí và giờ rời; 4 xem tuyến thực qua điểm nghỉ, lịch đầy đủ và nhập đơn giá trong range system config; 5 chế độ duyệt booking, ghi chú, tóm tắt và đăng. Điểm nghỉ tùy chọn, không tự đăng ở bước 4.
- Thanh tiến độ 5 bước có trên mọi bước. A xanh/B đỏ thống nhất ô địa chỉ và map; điều khiển map bằng icon sát phía trên dưới header. Mỗi bước một CTA chính, quay lại bằng mũi tên. Picker phải thấy thông tin, tọa độ ghim nhỏ mờ cập nhật và xác nhận; ngoài vùng báo rõ, chặn xác nhận.
- Chỉ commit/push sau người dùng review và yêu cầu rõ ràng.
