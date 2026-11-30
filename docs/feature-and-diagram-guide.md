# RouteShare — Bản đồ tính năng, nguồn báo cáo và diagram

Đối chiếu Backend `191a3de`, Frontend-mobile `e666f00` và AI-assistant `474d802` theo các nguồn bên dưới. Admin Web có baseline `origin/main` cục bộ `1f8c165`; màn hình hỗ trợ quan sát được trên nhánh riêng tại `578d36d`. Kiểm tra nhánh thực tế trước khi mô tả màn hình hỗ trợ sau chuyến. Mốc đối chiếu 27/11/2026. Các mốc này mô tả mã nguồn, còn trạng thái cloud, migration thực tế và nghiệm thu thiết bị cần bằng chứng riêng.

## Cách dùng để viết báo cáo

- Bắt đầu bằng mã F01–F14. Đọc luồng, điều kiện, lỗi và nguồn trong mục tương ứng. Đọc thêm [ma trận edge case](business-flows-and-edge-cases.md) cho các luồng đặt chỗ và chạy chuyến.
- [GraphQL schema](../src/schema.gql) cho biết operation, input, enum và kiểu trả về. Đọc resolver và service để xác định quyền, điều kiện chuyển trạng thái, biên giao dịch và side effect. Dùng test để xác định trường hợp được kiểm tra.
- [DBML](database-schema.dbml) mô tả quan hệ vật lý PostgreSQL. [Migration](../src/core/database/migrations/) là nguồn cho FK, trigger, check và partial index. [Hướng dẫn nâng cấp](database-schema-and-upgrade.md) ghi phạm vi đối chiếu với DB.
- Dùng UTC cho thời điểm lưu và `Asia/Ho_Chi_Minh` cho ngày địa phương, lịch định kỳ và hiển thị. Dùng trạng thái thực trong schema, giữ chuỗi giao diện tiếng Việt khi trích. Mọi giá trị cấu hình trong báo cáo cần phân biệt mặc định với override. Xem [catalog cấu hình](system-settings-catalog.md).

## Danh mục

| ID | Tính năng | Vai trò | Sơ đồ nên dùng |
|---|---|---|---|
| F01 | Tài khoản, xác thực, quyền và KYC | Người dùng, tài xế, quản trị | Use case, sequence |
| F02 | Đăng chuyến, bản đồ, điểm nghỉ | Tài xế | Activity, ERD |
| F03 | Tìm tuyến và xem trước đặt chỗ | Hành khách | Activity, sequence |
| F04 | Đặt chỗ, giữ ghế, hủy và sửa chuyến | Hành khách, tài xế | Sequence, state |
| F05 | Lịch và xuất bản định kỳ | Tài xế, worker | Activity, sequence |
| F06 | Đăng ký đi định kỳ và sửa thứ | Hành khách, tài xế, worker | State, sequence |
| F07 | GPS, giờ đón, lên xe, vắng khách | Hành khách, tài xế, worker | Sequence, state |
| F08 | Trả khách, xuống sớm và thu tiền | Hành khách, tài xế | Sequence, ERD |
| F09 | Lịch sử, đánh giá và khách quen | Hành khách, tài xế | Use case, ERD |
| F10 | Inbox, push và phục hồi | Người dùng, worker | Sequence |
| F11 | Chat và báo cáo hội thoại | Hai bên, quản trị | Sequence, ERD |
| F12 | Hỗ trợ sau chuyến | Người gửi, quản trị | State, activity |
| F13 | Điểm tuân thủ và quản trị | Người dùng, quản trị | State, ERD |
| F14 | Trợ lý tiếng Việt | Người dùng, API, bộ diễn giải | Component, sequence |

## F01 · Tài khoản, xác thực và kiểm duyệt

- Đăng ký bằng email/OTP hoặc Google theo luồng hỗ trợ. Số điện thoại là tùy chọn lúc tạo tài khoản, phải duy nhất nếu cung cấp; xác minh SMS là luồng riêng phụ thuộc nhà cung cấp. OTP đăng nhập/xác minh có vòng đời riêng với mã lên xe. NestJS Passport JWT xác thực trước khi xét quyền ADMIN hoặc USER.
- Tài xế khai hồ sơ và giấy tờ, gửi yêu cầu duyệt. Xe cũng có hồ sơ và kiểm duyệt riêng. Quản trị duyệt/từ chối đồng bộ và lưu trạng thái. Quyền đăng chuyến còn phụ thuộc điều kiện hồ sơ, xe, hạn chế và kiểm tra phía server.
- Ảnh hồ sơ, ảnh xe và giấy tờ đi qua quyền sở hữu hoặc quyền quản trị phù hợp. Khi storage chưa cấu hình, API báo lỗi; bản báo cáo phải nêu nhà cung cấp đã cấu hình thực tế nếu mô tả upload thành công.
- Nguồn: [auth](../src/modules/auth/), [users](../src/modules/users/), [drivers](../src/modules/drivers/), [vehicles](../src/modules/vehicles/), [admin](../src/modules/admin/). ERD: `users`, `driver_profiles`, `driver_verifications`, `vehicles`, `vehicle_verifications`.

## F02 · Đăng chuyến, bản đồ và điểm nghỉ

- Tài xế chọn chuyến một lần hoặc định kỳ từ đầu, xe, số ghế, tuyến, giờ, mức chia theo km và cách duyệt booking. Để đăng chuyến, server kiểm tra chủ sở hữu, điều kiện xe/tài xế, lead time và lịch trùng của xe hoặc tài xế với đệm 30 phút. Các lựa chọn và chính sách tiền áp dụng được lưu cùng chuyến.
- Điểm nghỉ nằm trong chính sách tuyến nền A–B đã xác thực. Tuyến lưu qua các điểm nghỉ quyết định ETA; thời gian dừng tính đúng một lần. Chọn địa điểm từ kết quả tìm hoặc thao tác chọn rõ ràng trên bản đồ. Camera di chuyển không đổi điểm đã chọn.
- `trip_stops` mô tả mốc của tài xế. `trip_route_legs` lưu hình học và metadata đi đường. `trip_legs` là các chặng cố định để giữ ghế; yêu cầu khách thêm khoảng `booking_segments` mà không ghi thêm stop công bố.
- Nguồn: [publication](../src/modules/trips/services/publication/), [maps](../src/modules/maps/), [trip entities](../src/modules/trips/entities/).

## F03 · Tìm chuyến và xem trước booking

1. Khách cung cấp điểm đón, điểm trả, giờ mong muốn và số ghế. PostGIS giới hạn theo bán kính chính sách trên route leg đã lưu, chiếu hai điểm lên tuyến và chỉ giữ cặp theo thứ tự đúng.
2. Tính ETA dự kiến và xét khung giờ. Giữ các cặp vị trí thay thế đến khi kiểm tra ghế theo toàn interval, đặc biệt khi tuyến đi gần cùng một điểm nhiều lần. Trả một kết quả đạt điều kiện trên mỗi trip.
3. Khi xem lại booking, dùng giá và giờ đón server xác nhận theo đoạn thực tế. Hiển thị điểm nghỉ ảnh hưởng đến đoạn khách. Khách xác nhận giờ đón trong preview; search time là tiêu chí lọc, còn live ETA là ước tính cập nhật.
4. Nếu quote thay đổi hoặc preview hết hiệu lực, yêu cầu xem lại trước khi tạo. Nếu giá ưu đãi mới chưa tải được, giữ đoạn/ghế và cho thử lại.
- Nguồn: [search](../src/modules/trips/services/search/), [bookings](../src/modules/bookings/), [settings](../src/modules/settings/).

## F04 · Booking, ghế theo chặng và thay đổi chuyến

- Chuyến PUBLISHED nhận booking mới. Chế độ thủ công tạo PENDING; chế độ tự động có thể CONFIRMED ngay khi đủ điều kiện. `clientRequestId` theo khách cùng fingerprint phân biệt retry giống nhau với gửi khác dữ liệu. CONFIRMED mới giữ chỗ.
- Khi duyệt, khóa chuyến và kiểm tra lại mọi chặng chồng lấn, deadline giờ đón và quyền tài xế. Từ chối các yêu cầu chồng lấn không còn đủ ghế trong cùng giao dịch; yêu cầu còn vừa sức chứa tiếp tục chờ. Quá giờ hẹn, PENDING hết hạn. Khi chuyến đã bắt đầu, duyệt yêu cầu cũ còn cần tiến độ hợp lệ và điểm đón ở phía trước.
- Hủy hoặc từ chối ghi nguyên nhân phù hợp, giải phóng ghế khi cần và lưu thông báo. Ranh giới lịch sử BOARD tách hủy thông thường khỏi ngoại lệ xảy ra khi khách đã lên xe.
- Sửa chuyến công bố giữ xe, số ghế và mức chia/km. Cắt quyền sửa mặc định 30 phút trước giờ hiện tại hoặc giờ đề xuất; server kiểm tra dưới khóa. Điều chỉnh giờ trong ngưỡng có thể giữ booking; thay đổi tuyến hoặc quá ngưỡng tạo chuyến thay thế, hủy booking bị ảnh hưởng và lưu liên kết/bằng chứng. Đặt chuyến thay thế cần preview và request mới.
- Nguồn: [booking writer](../src/modules/bookings/services/booking-writer.service.ts), [trip changes](../src/modules/trips/services/changes/). ERD: `trips`, `bookings`, `trip_legs`, `booking_segments`, `trip_changes`.

## F05 · Xuất bản định kỳ và quản lý mẫu

- Mẫu xác định chủ sở hữu, phiên bản, thứ, giờ địa phương và cấu hình tuyến/xe. Preview chọn đúng một ngày gần nhất mỗi thứ trong cửa sổ cho phép. Có thể chọn hôm nay nếu đủ lead time. Ngày vướng xung đột được báo riêng; preview hết hiệu lực hoặc ngày vừa xung đột phải xem lại.
- Xác nhận batch tạo toàn bộ ngày đã chọn trong một giao dịch. Khóa theo mẫu/owner và request identity. Mỗi occurrence theo mẫu/ngày có một chuyến hiện hành, có thể trỏ sang chuyến thay thế. Ngày đã hủy không tự sinh lại. Sửa mẫu tương lai tách khỏi sửa một chuyến theo ngày.
- Mặc định nhắc tài xế. Chế độ tự động cần owner bật rõ ràng sau batch đầu có xác nhận. Scheduler ghi durable work và cập nhật lần kiểm tra tiếp theo trước khi enqueue; worker kiểm tra lại eligibility, lịch và ngày còn thiếu. Tắt tự động/archival giữ chuyến và đặt chỗ đã tạo.
- Lịch nhắc gồm thứ Sáu 18:00 và kiểm tra ngày thiếu vào Chủ nhật. Quy tắc nghiệp vụ hiện hành còn yêu cầu nhắc riêng sau chuyến đã đăng cuối cùng hoàn tất nếu cùng mẫu không có chuyến công bố sắp tới. Đối chiếu hook hoàn tất và kiểm thử của bản đích trước khi mô tả trigger cuối là đã chạy.
- Nguồn: [recurring services](../src/modules/trips/services/recurring/), [recurring notices](recurring-trip-notifications.md). ERD: templates, batches, attempts, occurrences, template changes, recurring work outbox và notice dedupe.

## F06 · Đăng ký đi định kỳ

1. Khách chọn thứ trong lịch tài xế, đoạn đón/trả, ghế và chế độ. Phạm vi đồng ý giữ tuyến, xe, khung giờ và giới hạn mức chia. Đăng ký ban đầu chờ tài xế chủ mẫu duyệt.
2. Tài xế duyệt sau khi kiểm tra nhu cầu theo từng thứ và chồng lấn interval. Với đăng ký đã duyệt, occurrence xử lý tự đặt hoặc gửi lời mời ưu tiên; kiểm tra phạm vi, ghế thực tế và lịch đã xác nhận. Giữ deadline ưu tiên đã công bố, giới hạn bởi giờ khởi hành và giải phóng khi chuyến bắt đầu hoặc hủy.
3. Đổi thứ từ thẻ đăng ký ghi một `pendingWeekdays` thay cho đề nghị trước. Trong lúc chờ vẫn dùng thứ được duyệt. Từ chối xóa đề nghị; duyệt áp dụng lịch mới, đánh giá chuyến PUBLISHED đủ điều kiện trên thứ thêm và đóng quyền chưa dùng trên thứ bị bỏ. Booking đã tạo được giữ. Chọn danh sách rỗng dùng thao tác dừng riêng.
4. Thay đổi phạm vi trọng yếu có thể yêu cầu đồng ý/duyệt lại. Bỏ qua ngày hoặc dừng ngăn công việc tương lai; hủy nhiều booking yêu cầu xem trước và áp dụng riêng từng booking đủ điều kiện.
- Nguồn: [enrollment services](../src/modules/bookings/services/recurring/), [weekday migration](../src/core/database/migrations/1794800000000-AddRecurringPendingWeekdays.ts). ERD: enrollments, enrollment changes, exceptions, enrollment occurrences và work outbox.

## F07 · Chuyến đang chạy, GPS, lên xe và vắng khách

- Chủ chuyến bắt đầu trong khoảng từ 15 phút trước giờ dự kiến đến trước mốc 15 phút sau. Job quá hạn hết hạn chuyến nếu không có CONFIRMED; nếu có, xử lý hủy chuyến/booking và ghi vi phạm tài xế theo cơ chế vòng đời. Start và xử lý quá hạn khóa cùng trip.
- Vị trí xe theo foreground GPS và tuyến lưu. Hành khách chỉ có quyền trong chuyến đang chạy với booking phù hợp chưa xuống xe. GPS cũ hoặc lệch tuyến không làm căn cứ cập nhật ETA hay kết luận khách vắng. Giữ giờ hẹn đã lưu, hiển thị ETA riêng.
- Khách mở mã bốn chữ số của booking. Tài xế nhập, server kiểm tra mã Redis và giới hạn năm lần sai trong năm phút. BOARD trong PostgreSQL xác nhận lên xe và số ghế tính tiền bằng số đã đặt. Hủy và BOARD cạnh tranh trong write path; quyền xem dữ liệu bị thu hồi khi kết thúc điều kiện.
- Tài xế có thể báo không gặp khách khi đủ bằng chứng đến điểm và tới giờ hẹn; lưu sự kiện, giải phóng ghế và thông báo. Quyết định xử lý trách nhiệm là luồng quản trị riêng.
- Nguồn: [active](../src/modules/trips/services/active/), [lifecycle](../src/modules/trips/services/lifecycle/), [journey](../src/modules/bookings/services/journey/). ERD: trip/booking, trip operation events, booking stop events, driver violations. Vẽ Redis PIN trong sequence.

## F08 · Trả khách, xuống sớm và thu tiền

- ALIGHT bình thường yêu cầu đã BOARD và điều kiện đến điểm trả. Giao dịch ghi xuống xe và tiền cuối, dừng GPS phía khách, lưu thông báo. Mức chia/km là tổng phần khách chia trên chặng; phân bổ theo số ghế của booking onboard. Cộng phí snapshot rồi áp dụng ưu đãi snapshot và chính sách làm tròn.
- Xuống sớm do khách đề nghị tại điểm trên đoạn phía trước. Khách xem nghĩa vụ tiền, đồng ý hoặc rút. Khi xe đi qua điểm, yêu cầu có thể hết hiệu lực. Tài xế xác nhận xuống; thay đổi khoản tiền cần khách đồng ý lại. Ở commit main đối chiếu, engine còn trừ phần chi phí đã được nghĩa vụ trước bao phủ. Quy tắc đã duyệt cho bản sửa đổi giữ nghĩa vụ trên booking xuống sớm và tính khách sau theo occupancy thực tế, không bù trừ. Dùng [edge case quyết toán](journey-completion-edge-cases.md) và kiểm tra phiên bản đã lưu khi mô tả lịch sử.
- Xe hỏng miễn khoản của booking đang onboard, giữ tiền đã chốt của khách đã xuống. Tài xế có thể hoàn tất hành trình dù còn khoản chưa thu.
- Tiền mặt: tài xế chủ chuyến ghi nhận sau khi nhận. Chuyển khoản: tài xế được duyệt cấu hình tài khoản nhận; khách mở VietQR trên booking đã ALIGHT có tiền cuối dương, chưa thu và đủ điều kiện. Lần mở đầu lưu đích chuyển khoản theo booking và mã nội dung duy nhất. Mở lại đọc snapshot kể cả khi cài đặt tài khoản đã đổi. Khách chuyển qua ngân hàng, tài xế đối chiếu và xác nhận đã nhận. Đọc riêng tiến độ hành trình, tiền đã chốt và receipt. QR không cung cấp xác nhận của ngân hàng.
- Nguồn: [direct bank transfer](../src/modules/bookings/services/direct-bank-transfer.service.ts), [receipt](../src/modules/bookings/services/booking-receipt.service.ts), [booking operations resolver](../src/modules/bookings/booking-operations.resolver.ts). ERD: fare allocations, early-dropoff quotes, interruptions, receiving accounts, transfer destinations và receipt trên bookings.

## F09 · Lịch sử, đánh giá và khách quen

- Lịch sử dùng bản đồ đã lưu, điểm/giờ đã ghi, tiền chốt và tiền đã thu theo quyền từng vai. “Tiền thực nhận” phía tài xế lấy khoản đã xác nhận trừ phí tương ứng.
- Khách đánh giá sau ALIGHT đã xác thực; tài xế chọn từng booking đủ điều kiện sau khi hoàn tất chuyến. Đánh giá tùy chọn, cần sao chủ động; 1–2 sao cần lý do. Booking hủy/vắng không đủ điều kiện. Phân biệt số lượt đánh giá theo vai với số chuyến; lịch sử đánh giá đã gửi có phân trang và chỉ chủ tài khoản đọc.
- Tài xế thêm “Khách quen” sau ALIGHT; ưu đãi theo tỷ lệ hợp lệ và cap cấu hình. Bật, đổi hoặc tắt tác động quote và booking mới; booking đã tạo giữ snapshot. Chi phí trước/sau giảm hiển thị theo dữ liệu server. Đặt định kỳ cũng áp dụng ưu đãi tại thời điểm sinh booking.
- Nguồn: [reviews](../src/modules/reviews/), [bookings](../src/modules/bookings/), [drivers](../src/modules/drivers/). ERD: `reviews`, `review_invitations`, `driver_passenger_preferences`, `bookings`.

## F10 · Inbox, push và phục hồi

- Giao dịch nghiệp vụ ghi inbox và push outbox theo người nhận/sự kiện; sau commit mới enqueue BullMQ. Retry và recovery tìm intent chưa dispatch hoặc lease hết hạn. Mỗi thiết bị có trạng thái gửi riêng. Provider chấp nhận, thiết bị hiển thị và người dùng đã đọc là ba tín hiệu khác nhau.
- Inbox cá nhân nhóm theo ngày Việt Nam, phân trang, mở nội dung đã lưu. Đánh dấu đã đọc và mở đối tượng là thao tác riêng. Push token thuộc tài khoản đang đăng nhập; logout chỉ tháo token của chủ hiện tại, token lỗi được dọn.
- Nguồn: [notifications](../src/modules/notifications/), [runbook](booking-notifications-runbook.md). ERD: notifications, push tokens, push outbox, devices, replay audit. Chat dùng nhánh push riêng trong F11.

## F11 · Chat và báo cáo hội thoại

- Hội thoại gắn đúng một booking đã xác nhận hoặc đăng ký định kỳ đã duyệt. Hai bên có quyền theo vòng đời subject, cửa sổ gửi và cửa sổ đọc. Gửi text có khóa idempotency, thứ tự bằng position, giới hạn tần suất và expiry. Subscription báo có thay đổi; client catch up theo cursor rồi dedupe, cập nhật vị trí đọc đơn điệu.
- Ẩn hội thoại áp dụng cho cá nhân. Push generically báo có tin qua bảng device delivery riêng. Vòng đời chat và vòng đời thông báo booking được vẽ thành hai nhánh độc lập. Báo cáo hội thoại và bằng chứng quản trị có quyền và thời gian lưu riêng.
- Nguồn: [chat](../src/modules/chat/), [chat contract và migrations](database-schema-and-upgrade.md#chat-database-contract), [support](../src/modules/support/). ERD: conversations, messages, read positions, hidden participants, chat push deliveries, incident reports/evidence.

## F12 · Hỗ trợ sau chuyến

1. Người có quyền trên booking/trip đủ điều kiện mở danh mục, chọn vấn đề và gửi hồ sơ. Case giữ mã issue và dữ liệu liên quan; retry gắn alias request vào kết quả. Quy tắc chống hồ sơ mở trùng dựa trên đối tượng và người báo cáo.
2. Hồ sơ vào `QUEUED`. Quản trị nhận hồ sơ thành `ASSIGNED`, có thể chuyển người xử lý, đổi phân loại, liên kết hồ sơ và lưu bằng chứng được phép. Hồ sơ kẹt ở người xử lý không hoạt động có nhánh trả hàng đợi.
3. Công bố phản hồi đưa hồ sơ sang `RESOLVED`, lưu sự kiện và thông báo cho người báo cáo. Mở lại theo quyền và quy tắc của hồ sơ. Nội dung nội bộ và nội dung công bố có phạm vi đọc riêng.
- Nguồn: [support resolvers và services](../src/modules/support/). ERD: topics, issues, cases, events, request aliases, evidence và notifications. Kiểm tra riêng phiên bản giao diện quản trị khi trích dẫn tên nút và thao tác.

## F13 · Điểm tuân thủ và quản trị

- Mỗi vai tài xế/hành khách có 12 điểm khởi đầu, tính từ sổ quyết định và giới hạn trong 0–12. Admin chọn vi phạm theo vai, chuyến và booking khi áp dụng, nhập lý do. Không tự trừ điểm chỉ vì có báo cáo hoặc kết quả hỗ trợ.
- Mỗi người/vai/chuyến có tối đa một quyết định trừ. Quyết định đảo tham chiếu bản gốc, chỉ ghi một lần, không sửa lịch sử. Thông báo đồng giao dịch với quyết định. Hết điểm hành khách chặn tạo booking mới; hết điểm tài xế chặn đăng chuyến mới, gồm batch định kỳ. Cơ chế vi phạm vòng đời cũ vẫn có kiểm tra chống xử lý trùng đối với trường hợp liên quan.
- Quản trị còn có KYC, cấu hình kiểu dữ liệu đã đăng ký, theo dõi thay đổi chuyến, batch/đăng ký/work và các luồng hỗ trợ. Khi vẽ, đặt guard ADMIN ở API, quyền owner ở bước thao tác tài nguyên, và ghi phân biệt sổ điểm với driver violations.
- Nguồn: [conduct](../src/modules/conduct/), [admin](../src/modules/admin/), [settings](system-settings-catalog.md). ERD: conduct decisions, users, trips, bookings và driver violations.

## F14 · Trợ lý tiếng Việt

- Ứng dụng gửi lượt chat với phiên thuộc người dùng. NestJS xác thực owner, giữ session ở Redis và gửi ngữ cảnh giới hạn cho bộ diễn giải FastAPI. NestJS dùng dịch vụ tìm chuyến và chính sách thật để tạo kết quả và card.
- Khách bổ sung tiêu chí nếu thiếu, chọn kết quả hợp lệ để mở review. Giữ thao tác xác nhận đặt chỗ rõ ràng và dùng luồng booking chuẩn. Trợ lý yêu cầu đồng ý trước khi đọc dữ liệu cá nhân; đọc theo scope lịch sắp tới, lịch sử hoặc đăng ký định kỳ đã chọn.
- Bản Backend main đối chiếu trả lịch sắp tới phía hành khách. Quy tắc hiện hành yêu cầu trả thêm chuyến PUBLISHED sắp tới do tài khoản sở hữu; phần phân trang độc lập và driver cards được thấy trong thay đổi Backend cục bộ khi đối chiếu. Xác minh hợp đồng mobile và commit đích trước khi ghi phần này là đã phát hành.
- Nguồn: [assistant](../src/modules/assistant/), [assistant deployment](../deploy/SETUP.md). PostgreSQL giữ dữ liệu nghiệp vụ, Redis giữ nội dung phiên có thời hạn. Không thêm thực thể chat trợ lý vào ERD PostgreSQL chỉ dựa trên DTO.

## Hợp đồng GraphQL cho báo cáo và sequence

Các tên dưới đây là operation trên Backend main đã đối chiếu. Tra [schema](../src/schema.gql) để lấy kiểu và tham số.

| Feature | Đọc hoặc xem trước | Ghi hoặc sự kiện |
|---|---|---|
| F02–F03 | `previewTripRoute`, `tripScheduleConflict`, `searchTripsForPassenger`, `bookingPreview`, `bookingReviewState` | `createTrip` |
| F04 | `booking`, `driverTripBookings`, `previewTripChange` | `createBooking`, `confirmBooking`, `rejectBooking`, `cancelBooking`, `changeDriverTrip`, `cancelDriverTrip` |
| F05 | `previewRecurringBatch`, `recurringSchedule`, `recurringTripTemplateDraft` | `saveRecurringTripTemplate`, `publishRecurringBatch`, `setRecurringPublicationMode`, `updateRecurringSchedule`, `archiveRecurringTripTemplate` |
| F06 | `myRecurringEnrollments`, `driverRecurringEnrollments`, `recurringEnrollmentOccurrences` | `requestRecurringEnrollment`, `updateRecurringWeekdays`, `approveRecurringEnrollment`, `rejectRecurringEnrollment`, `renewRecurringEnrollmentConsent`, `acceptRecurringInvitation`, `declineRecurringInvitation`, `skipRecurringDates`, `stopRecurringEnrollment`, `prepareRecurringCancellation`, `cancelRecurringBookings` |
| F07–F08 | `activeTrip`, `bookingTransferStatus`, `receivingBanks` | `startTrip`, `updateTripPosition`, `boardBooking`, `alightBooking`, `interruptTripForBreakdown`, `completeTrip`, `saveReceivingAccount`, `openBookingTransfer`, `confirmBookingReceipt`, `confirmBookingTransfer` |
| F09 | `myBookings`, `driverTripSummary`, `tripReviewCandidates`, `repeatPassengerPreferenceForBooking` | Xem resolver Reviews, Drivers và Bookings cho thao tác theo vai |
| F11 | `bookingChatHistory`, `enrollmentChatHistory`, `myChatInbox` | `sendBookingChatMessage`, `markBookingChatRead`, `hideChatForMe`, `bookingChatChanged`, `enrollmentChatChanged`, `reportBookingIncident` |
| F12 | `postTripSupportCatalog`, `mySupportCases`, `adminSupportCases`, `adminSupportCase` | `submitSupportCase`, `claimSupportCase`, `reassignSupportCase`, `requeueSupportCase`, `reclassifySupportCase`, `saveSupportCaseEvidence`, `publishSupportCaseResult`, `reopenSupportCase` |
| F13 | `myConductHistory`, `adminConductHistory`, `adminAccountConduct`, `adminTripChanges` | `adminDeductConduct`, `adminReverseConduct` |
| F14 | `assistantConversation` | `openAssistantConversation`, `sendAssistantTurn`, `issueAssistantSessionToken` |

## Diagram mẫu

### Sequence · Đặt chỗ thủ công

~~~mermaid
sequenceDiagram
    actor P as Hành khách
    actor D as Tài xế
    participant API as NestJS GraphQL
    participant DB as PostgreSQL/PostGIS
    participant Q as BullMQ
    P->>API: Tìm theo điểm, giờ và số ghế
    API->>DB: Cặp vị trí hợp lệ và ghế theo interval
    P->>API: Xác nhận preview và gửi request ID
    API->>DB: Ghi PENDING và inbox/outbox
    DB-->>API: Commit
    API->>Q: Dispatch thông báo
    D->>API: Duyệt yêu cầu
    API->>DB: Khóa trip, kiểm tra deadline và sức chứa
    alt Còn đủ ghế, còn hạn
        API->>DB: CONFIRMED, giữ ghế và ghi thông báo
    else Hết chỗ hoặc quá hạn
        API-->>D: Kết quả nghiệp vụ theo trạng thái chính thức
    end
    DB-->>API: Trạng thái đã lưu
    P->>API: Mở chi tiết đặt chỗ
~~~

### Sequence · Duyệt đổi thứ định kỳ

~~~mermaid
sequenceDiagram
    actor P as Hành khách
    actor D as Tài xế chủ mẫu
    participant API as RecurringEnrollmentService
    participant DB as PostgreSQL
    participant W as Recurring worker
    P->>API: updateRecurringWeekdays với expectedVersion
    API->>DB: Giữ approved scope, ghi pending weekdays và audit
    alt Tài xế duyệt
        D->>API: approveRecurringEnrollment với version mới
        API->>DB: Khóa mẫu và enrollment, kiểm tra thứ và sức chứa
        API->>DB: Cập nhật lịch, giữ booking đã tạo, đánh giá occurrence đủ điều kiện
        DB-->>API: Commit
        W->>DB: Thực thi theo chế độ và kiểm tra lại điều kiện
    else Tài xế từ chối
        D->>API: rejectRecurringEnrollment
        API->>DB: Xóa đề nghị, giữ lịch duyệt
    end
~~~

### Sequence · VietQR sau khi xuống xe

~~~mermaid
sequenceDiagram
    actor D as Tài xế
    actor P as Hành khách
    participant API as NestJS
    participant DB as PostgreSQL
    participant B as Ứng dụng ngân hàng
    D->>API: Xác nhận ALIGHT
    API->>DB: Ghi ALIGHT, tiền cuối và thông báo
    P->>API: openBookingTransfer
    API->>DB: Khóa booking, kiểm tra owner và tiền, lấy hoặc tạo snapshot
    API-->>P: VietQR, số tiền, nội dung chuyển khoản
    P->>B: Chuyển trực tiếp cho tài xế
    D->>B: Đối chiếu khoản đã nhận
    D->>API: confirmBookingTransfer
    API->>DB: Ghi receipt BANK_TRANSFER
    P->>API: Xem trạng thái khoản đã thu
~~~

### State · Xử lý hỗ trợ

~~~mermaid
stateDiagram-v2
    [*] --> QUEUED: Gửi hồ sơ đủ điều kiện
    QUEUED --> ASSIGNED: Admin nhận
    ASSIGNED --> ASSIGNED: Chuyển người xử lý
    ASSIGNED --> QUEUED: Trả về hàng đợi
    ASSIGNED --> RESOLVED: Công bố phản hồi
    RESOLVED --> QUEUED: Người gửi mở lại đủ điều kiện
~~~

### ERD · Khoản phải trả, VietQR và điểm tuân thủ

~~~mermaid
erDiagram
    USERS ||--o| DRIVER_RECEIVING_ACCOUNTS : owns
    USERS ||--o{ TRIPS : drives
    USERS ||--o{ BOOKINGS : requests
    TRIPS ||--o{ BOOKINGS : carries
    BOOKINGS ||--o| BOOKING_TRANSFER_DESTINATIONS : snapshots
    BOOKINGS ||--o{ BOOKING_FARE_ALLOCATIONS : itemizes
    USERS ||--o{ CONDUCT_DECISIONS : receives
    USERS ||--o{ CONDUCT_DECISIONS : issues_as_admin
    TRIPS ||--o{ CONDUCT_DECISIONS : contextualizes
    BOOKINGS o|--o{ CONDUCT_DECISIONS : contextualizes
    CONDUCT_DECISIONS o|--o| CONDUCT_DECISIONS : reverses
~~~

## Phân rã sơ đồ dữ liệu theo báo cáo

| Chủ đề | Gốc và các nhánh chính |
|---|---|
| Hồ sơ xe/tài xế | users → driver_profiles → vehicles; hồ sơ kiểm duyệt và người duyệt |
| Tuyến và đặt ghế | trips → trip_route_legs/trip_legs/trip_stops; bookings → booking_segments; nối segment về đúng trip leg |
| Vận hành | trips → trip_operation_events; bookings → booking_stop_events; reviews, invitations, interruptions |
| Lịch định kỳ | template → occurrence, batch, attempts, change; enrollment → change, exception, occurrence; liên kết booking đã sinh |
| Hỗ trợ và chat | conversations → messages/read positions/hidden participants; support cases → events/evidence/request aliases; catalog topics và issues |
| Thông báo | notifications → push outbox → thiết bị; replay audit; thêm subject FK và XOR khi vẽ chi tiết |
| Tiền và tuân thủ | Dùng ERD ví dụ và thêm bảng quote, trường receipt trên booking, ràng buộc partial unique của conduct |

Khi tạo ERD, dùng FK trong DBML để đặt cardinality và đánh dấu cột nullable. Các quan hệ logic qua snapshot hoặc Redis được ghi chú bên cạnh. Với sequence, ghi rõ từng actor, guard, mốc commit, retry và trạng thái thấy được trên UI. Với state diagram, dùng sơ đồ riêng cho Trip, Booking, hỗ trợ và thu tiền. Ví dụ hoàn tất Trip không tự xác nhận receipt, và trạng thái đăng ký định kỳ không phải trạng thái của booking từng ngày.

## Mẫu yêu cầu cho AI agent

> Đọc feature-and-diagram-guide.md, business-flows-and-edge-cases.md và database-schema.dbml trong Backend/docs. Với F04 và F06, viết báo cáo tiếng Việt gồm actor, tiền điều kiện, luồng chính, nhánh lỗi, dữ liệu ghi, tính idempotent và thông báo. Vẽ Mermaid sequence cho phê duyệt đổi thứ và ERD cho các bảng liên quan. Trích dẫn đường dẫn mã, tên operation, migration và commit. Khi có hành vi mới chỉ nằm ở working tree hoặc chưa có bằng chứng triển khai, ghi rõ phạm vi xác minh.
