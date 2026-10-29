# RouteShare — Danh mục nghiệp vụ và edge case

Chi tiết các tình huống đã chốt cho trả khách, xuống sớm, chốt tiền, thu tiền và xe hỏng: [Kết thúc hành trình — edge case](journey-completion-edge-cases.md).

**Ngày tổng hợp:** 28/10/2026 · **Đối tượng:** thành viên dự án, reviewer, tester và người chuẩn bị demo.

Tài liệu này gom các quy tắc và cách xử lý để tra cứu, lập test case và review. Đây không phải chứng nhận rằng mọi tình huống đã chạy thành công trên thiết bị hoặc database đang triển khai.

## Cách đọc trạng thái

| Nhãn | Ý nghĩa |
|---|---|
| **Có luồng** | Đã được ghi nhận có triển khai trong master context và các phần code đã đối chiếu trong quá trình phát triển. Không mặc định đã nghiệm thu trên máy thật. |
| **Dev / chờ native** | Có code active-trip, nhưng còn giới hạn phát hành và cần nghiệm thu hai thiết bị. |
| **Đang triển khai** | Có thiết kế được duyệt và code đang thay đổi trong workspace; chưa kết luận đầy đủ hoặc đã triển khai vào DB/app. |
| **Thiết kế / chưa đủ luồng** | Mới có quy tắc, schema hoặc một phần xử lý; không giới thiệu là tính năng dùng được trọn vẹn. |
| **Chưa hỗ trợ / cần chốt** | Không tự suy diễn hành vi khi chưa có quyết định hoặc triển khai. |

**Thứ tự ưu tiên:** quyết định mới nhất trong master context và thiết kế đã duyệt > ghi chú cũ. Đặc biệt, luồng trả khách mới là **ALIGHT + chốt tiền → thông báo số tiền → xác nhận đã thu riêng**, thay cho ghi chú cũ yêu cầu thanh toán trước ALIGHT.

## 1. Nguyên tắc sản phẩm

- Chia sẻ chi phí trên chuyến đi riêng đã có kế hoạch của tài xế; khách đặt các chặng nằm trên tuyến đó.
- Số tiền tài xế nhập theo km là tổng phần chi phí chia cho khách trên chặng, không phải đơn giá cho mỗi khách và không bao gồm phần riêng tài xế.
- Chỉ booking đã xác nhận giữ ghế. Khi tính chi phí thực tế, booking phải có xác nhận BOARD; số chỗ tính theo số đã đặt, không nhập lại số người thực lên.
- Ghế vật lý, giá chốt, thu tiền và phí nền tảng là các khái niệm riêng. Không suy ra đã thanh toán từ việc chuyến kết thúc.
- Thời gian tìm kiếm, giờ hẹn đón đã chấp nhận và ETA realtime là ba dữ liệu khác nhau.

## 2. Tài khoản, xác thực và quyền truy cập

| ID | Tình huống / edge case | Cách xử lý / ràng buộc | Trạng thái |
|---|---|---|---|
| AUTH-01 | Đăng nhập bằng email hoặc số điện thoại | Xác thực mật khẩu; thông tin sai trả lỗi nghiệp vụ tiếng Việt. | Có luồng |
| AUTH-02 | Mật khẩu quá ngắn | Tối thiểu 8 ký tự; lưu hash bcrypt, không lưu mật khẩu thuần. | Có luồng |
| AUTH-03 | OTP hết hạn, gửi lại liên tục | OTP đăng nhập/đăng ký/khôi phục tách khỏi PIN đón; thời hạn và giới hạn theo luồng auth. Master ghi OTP email 5 phút, cooldown 60 giây và giới hạn gửi. | Có luồng; gateway SMS phụ thuộc triển khai |
| AUTH-04 | Token đặt lại mật khẩu bị dùng sai mục đích | Kiểm tra purpose và thời hạn; không coi reset token là quyền truy cập nghiệp vụ. | Có luồng |
| AUTH-05 | Client truyền userId của người khác | Chủ thể lấy từ JWT đã xác minh; không dùng userId do client truyền làm căn cứ sở hữu. | Có luồng |
| AUTH-06 | Người dùng thường gọi chức năng admin | Xác thực trước, kiểm tra role sau; ADMIN/USER tách với điều kiện được làm tài xế. | Có luồng |
| AUTH-07 | Xem ảnh KYC, giấy tờ, GPS của người khác | Giới hạn theo chủ sở hữu/admin và quyền cụ thể; media riêng dùng URL có quyền/thời hạn theo hợp đồng KYC. | Có luồng |
| AUTH-08 | Restore DB cũ | Dữ liệu cũ có thể khôi phục cả strike/suspension; không tự xóa vi phạm hoặc giả lập đã chạy migration. | Quy tắc vận hành |

Lưu ý: master có một số mô tả onboarding/phone cũ. Ràng buộc hiện hành về phone phải theo AGENTS và luồng auth hiện tại; không dùng bảng này để thay đổi yêu cầu phone hoặc khẳng định SMS gateway đã hoạt động.

## 3. Điều kiện tài xế, xe và đăng chuyến

| ID | Tình huống / edge case | Cách xử lý / ràng buộc | Trạng thái |
|---|---|---|---|
| PUB-01 | Chưa được duyệt làm tài xế / xe chưa hợp lệ | Backend kiểm tra điều kiện tài xế và xe trước khi đăng; không chỉ dựa vào việc FE ẩn nút. | Có luồng |
| PUB-02 | Tài xế đang bị hạn chế đăng chuyến | Chặn ở backend; mobile có modal thông báo deadline. Xác nhận modal về Home. | Có luồng |
| PUB-03 | Vào lại màn đăng nhiều lần | Gộp kiểm tra điều kiện, cooldown 30 giây; lỗi mạng tách khỏi kết luận không đủ điều kiện. | Có luồng |
| PUB-04 | Chuyến mới trùng lịch tài xế hoặc xe | Từ chối overlap, tính cả khoảng đệm 30 phút. | Có luồng |
| PUB-05 | Đăng/tìm ngày quá xa | Cho hôm nay đến hết ngày hôm nay + 7 theo lịch Việt Nam; lead time theo system settings. | Có luồng |
| PUB-06 | Giá ngoài giới hạn | Backend đọc cấu hình min/max, kiểm tra khi đăng. Giá đã đăng không tự đổi khi admin sửa setting. | Có luồng |
| PUB-07 | Chọn chế độ tự động/thủ công | Chọn lúc đăng; không có nút đổi chế độ sau đăng hoặc đóng nhận booking trong phạm vi đã chốt. | Có luồng / giới hạn sản phẩm |
| PUB-08 | Điểm nghỉ xa tuyến hoặc dùng baseline của người khác | Kiểm tra khoảng cách tới baseline A–B đã xác nhận, quyền sở hữu và policy server. Mặc định khoảng cách tối đa 1 km. | Có luồng |
| PUB-09 | Quá nhiều điểm nghỉ / nghỉ quá lâu | Tối đa 5 điểm nghỉ theo thiết kế hiện hành; giới hạn thời gian nghỉ từ settings, mặc định 30 phút. | Có luồng |
| PUB-10 | Đổi tuyến làm giờ xuất phát/giờ nghỉ không hợp lệ | Chặn và yêu cầu chọn lại; không âm thầm dời lịch đã chọn. Không thêm nội dung hành trình sau khi đăng. | Có luồng |
| PUB-11 | Không có điểm nghỉ | Cho phép; điểm nghỉ là mốc hành trình tùy chọn, không phải danh sách duy nhất cho khách đón/trả. | Có luồng |

## 4. Bản đồ, chọn vị trí và tìm chuyến

| ID | Tình huống / edge case | Cách xử lý / ràng buộc | Trạng thái |
|---|---|---|---|
| MAP-01 | Kéo/zoom map nhưng chưa chọn điểm | Không đổi điểm đã chọn, không reverse-geocode liên tục. Chỉ chọn khi người dùng chạm map. | Có luồng |
| MAP-02 | Mở lại hành trình đã lưu | Tái sử dụng geometry và lịch đã lưu; không cần gọi Directions lại chỉ để hiển thị. | Có luồng |
| MAP-03 | Map tải line trước, nền/chữ sau | Đây là các tài nguyên khác nhau; proxy Goong có timeout/cache. Không coi có line là nền map đã tải xong. | Có code; cần đo trên thiết bị |
| SEARCH-01 | Khách tìm B→C trên chuyến A→C | Match theo các vị trí có thứ tự dọc route, bán kính và thời gian; không cần trùng endpoint tài xế. | Có luồng |
| SEARCH-02 | Điểm trả nằm trước điểm đón | Loại cặp không đúng thứ tự trên saved route. | Có luồng |
| SEARCH-03 | Route vòng hoặc đi qua cùng khu vực nhiều lần | Giữ các cặp passage có thứ tự/thời gian phù hợp đến khi kiểm tra capacity; không chỉ lấy điểm gần nhất rồi kết luận hết ghế. | Có luồng |
| SEARCH-04 | Một trip sinh nhiều cặp đón/trả phù hợp | Trả một kết quả đủ ghế cho mỗi trip; không nhân bản card theo số cặp candidate. | Có luồng |
| SEARCH-05 | Đủ ghế một đoạn nhưng thiếu ở đoạn giữa | Dùng số ghế khả dụng nhỏ nhất trên toàn interval khách đi. | Có luồng |
| SEARCH-06 | Bán kính tìm quá lớn | Trần 5 km; giá trị mặc định do system settings. Truy vấn PostGIS, không tải toàn bộ trip rồi lọc trong Node. | Có luồng |
| SEARCH-07 | Có điểm nghỉ trước điểm đón hoặc trong chặng | ETA lịch tính thời gian chờ đúng một lần; khách xem các nghỉ ảnh hưởng chặng, có giờ đến/rời. | Có luồng |
| SEARCH-08 | Đã chọn số chỗ ở tìm kiếm | Giữ sang preview/đặt chỗ; kết quả đã phải đủ chỗ theo interval, không bắt chọn lại vô cớ. | Có luồng |
| SEARCH-09 | Khách xem route trước khi đặt | Hiện tuyến tài xế làm ngữ cảnh và nhấn chặng khách; không coi đó là vị trí GPS live của xe. | Có luồng |

## 5. Booking, duyệt và ghế theo chặng

| ID | Tình huống / edge case | Cách xử lý / ràng buộc | Trạng thái |
|---|---|---|---|
| BOOK-01 | Khách đặt chuyến của chính mình | Từ chối. | Có luồng |
| BOOK-02 | Double tap / timeout rồi gửi lại | clientRequestId theo passenger; cùng key/cùng payload trả booking cũ, không thêm ghế hoặc thông báo. | Có luồng |
| BOOK-03 | Dùng lại key nhưng đổi điểm/số ghế/giờ chấp nhận | Báo conflict; không đổi booking cũ. | Có luồng |
| BOOK-04 | Preview cũ có giờ đón đã thay đổi | Kiểm tra acceptedPickupTime với saved schedule trong trip lock, dung sai serialize/projection tối đa 1 ms; từ chối trước khi ghi nếu không khớp. | Có luồng |
| BOOK-05 | Giờ tìm kiếm khác giờ xe dự kiến đón đã chấp nhận | Lưu giờ từ preview được server kiểm tra vào planned_pickup_time; không thay bằng giờ tìm hoặc ETA realtime. | Có luồng |
| BOOK-06 | Nhiều khách đồng thời đặt/được duyệt | Lock trip và recheck mọi đoạn overlap trong transaction; không bán vượt ghế. | Có luồng |
| BOOK-07 | Booking thủ công đang PENDING | Không giữ ghế. Nhiều yêu cầu chờ có thể vượt tổng ghế nhưng không bảo đảm được duyệt. | Có luồng |
| BOOK-08 | Auto-approval | Vẫn phải đủ điều kiện và đủ ghế; tạo CONFIRMED trong transaction. | Có luồng |
| BOOK-09 | Duyệt một khách làm các request khác không còn đủ ghế | Reject request không fit toàn interval với SEATS_UNAVAILABLE trong cùng trip lock; request không overlap vẫn chờ. | Có luồng |
| BOOK-10 | Khách đã xác nhận hủy sau đó | Request từng bị reject không tự sống lại; khách phải tạo yêu cầu mới. | Có luồng |
| BOOK-11 | PENDING đến đúng giờ hẹn nhưng chưa duyệt | EXPIRED. Duyệt phải kiểm tra deadline kể cả worker hết hạn đang trễ. | Có luồng |
| BOOK-12 | Bấm duyệt/hủy/hết hạn lặp | Không lặp tác dụng nếu state đã chuyển; state không phù hợp bị từ chối. | Có luồng |
| BOOK-13 | Tài xế từ chối | Lý do ngắn tùy chọn, có gợi ý sửa được. Hết ghế/hết hạn dùng nguyên nhân hệ thống, không giả là tài xế chủ động từ chối. | Có luồng |
| BOOK-14 | Ghế bị chiếm ở những chặng khác nhau | Hiển thị reserved/free theo subinterval. Ghế dùng lại sau trả khách; mốc nghỉ tự nó không chiếm/thả ghế. | Có luồng |
| BOOK-15 | Hai khách trả/đón tại cùng boundary | Thứ tự giải phóng ghế trước rồi sử dụng cho đón tại boundary đó. Không sửa published trip_stops để thêm điểm khách. | Có luồng |
| BOOK-16 | Sau đặt chỗ phải bấm Back nhiều lần | Xóa history tìm/preview và giữ Home ngay dưới chi tiết booking. | Có luồng |

## 6. Chuyến hết hạn, tài xế không bắt đầu và hạn chế tài khoản

| ID | Tình huống / edge case | Cách xử lý / ràng buộc | Trạng thái |
|---|---|---|---|
| LIFE-01 | Đến giờ xuất phát +15 phút, không có CONFIRMED | Hết hạn trip và xử lý request còn chờ; không ghi tài xế bỏ khách đã xác nhận khi thực tế không có. | Có luồng |
| LIFE-02 | Đến +15 phút, có CONFIRMED nhưng tài xế chưa bắt đầu | Atomically hủy trip/booking, ghi nhận driver no-show và inbox các bên; không tuyên bố đã hoàn tiền. | Có luồng |
| LIFE-03 | Worker chạy trùng hoặc restart | Deduplicate vi phạm theo trip/type; state và violation cùng transaction. | Có luồng |
| LIFE-04 | Nhiều trip tác động strike đồng thời | Lock driver profile khi cập nhật strike/suspension. Strike thứ ba thu hồi duyệt, chờ admin review. | Có luồng |
| LIFE-05 | Backend dừng khi job đến hạn | BullMQ phục hồi overdue published trips; không dựa vào việc màn hình đang mở. | Có luồng |
| LIFE-06 | Start và job no-show cùng lúc | Serialize bằng trip lock; backend quyết định state thắng, client không tự kết luận. | Dev / chờ native |

## 7. Bắt đầu chuyến, GPS và ETA

| ID | Tình huống / edge case | Cách xử lý / ràng buộc | Trạng thái |
|---|---|---|---|
| ACTIVE-01 | Bắt đầu quá sớm / quá muộn | Chỉ trong [xuất phát −15 phút, xuất phát +15 phút). Có thể start khi chưa có khách; retry không start hai lần. | Dev / chờ native |
| ACTIVE-02 | Home có chuyến đang chạy | Hiện thẻ đang diễn ra cho đúng vai trò, mở vào map và panel hành trình. | Dev / chờ native |
| ACTIVE-03 | Không còn chuyến chạy / app background | Không poll list rỗng; refresh khi focus/foreground/push. Chỉ poll khi có active list và màn/app đang hiển thị. | Dev / chờ native |
| ACTIVE-04 | Người không liên quan hoặc PENDING muốn xem GPS xe | Không cấp quyền; chỉ owner driver và khách CONFIRMED chưa ALIGHT khi trip active. | Dev / chờ native |
| ACTIVE-05 | Khách hủy, vắng, ALIGHT hoặc trip kết thúc | Thu hồi quyền tracking cả ở API/cache; không chỉ ẩn marker FE. | Dev / chờ native |
| ACTIVE-06 | GPS cũ, quá kém chính xác, sai thời gian hoặc lệch tuyến | Không coi là tiến độ đáng tin hay ETA live; một số thao tác cần chờ GPS hợp lệ. Không bịa vị trí thay thế. | Dev / chờ native |
| ACTIVE-07 | GPS đi hơi quá pin nghỉ | Điểm nghỉ còn dang dở được giải quyết bằng event, không tự biến mất vì tọa độ vượt pin. | Dev / chờ native |
| ACTIVE-08 | Route projection khác search fraction | Dùng fractions phù hợp saved PostGIS geometry; khoảng cách mét dùng riêng cho ngưỡng gần/xa. | Dev / chờ native |
| ACTIVE-09 | Xe đến sớm | Giữ giờ hẹn; tài xế chờ đến hẹn trừ khi khách tự nguyện lên sớm. ETA thay đổi không ghi đè giờ hẹn. | Dev / chờ native |
| ACTIVE-10 | Mất mạng tạm thời | Retry foreground có giới hạn 2/5/10 giây; không coi transport error là mất quyền vĩnh viễn, không hiển thị GPS cũ như mới. | Dev / chờ native |
| ACTIVE-11 | Khách mới muốn đặt khi trip đã chạy | Không tạo booking mới theo phạm vi hiện hành. PENDING cũ chỉ được duyệt khi còn hạn, đủ ghế và tiến độ/GPS cho phép. | Dev / chờ native |
| ACTIVE-12 | Xe đã đi qua điểm đón của PENDING | Chỉ kết thúc request khi tiến độ đáng tin chứng minh đã qua; GPS cũ chặn duyệt, không đủ để tự reject. | Dev / chờ native |

## 8. Đón khách, PIN, hủy và ghi nhận vắng

| ID | Tình huống / edge case | Cách xử lý / ràng buộc | Trạng thái |
|---|---|---|---|
| PICK-01 | Đến điểm đón | Tài xế xác nhận đến gần đúng điểm, theo thứ tự hành trình và GPS đủ điều kiện. | Dev / chờ native |
| PICK-02 | Xác nhận đón | Phải đúng booking, online, đúng PIN và các điều kiện hành trình. Ghi BOARD là bằng chứng chính thức. | Dev / chờ native |
| PICK-03 | PIN có số 0 đầu | Đúng 4 ký tự số, giữ nguyên số 0; không ép kiểu thành số nguyên để hiển thị. | Dev / chờ native |
| PICK-04 | Nhập sai PIN liên tục | Tối đa 5 lần sai trong 5 phút; mã tách namespace OTP đăng nhập. | Dev / chờ native |
| PICK-05 | Redis mất mã / hết TTL | Khách được cấp lại qua luồng có kiểm tra quyền; không có tài xế bypass PIN. Không tự tạo BOARD vì khách đứng gần xe. | Dev / chờ native |
| PICK-06 | App có PIN nhưng Redis không còn | App có cache riêng; cache hiển thị không chứng minh PIN còn hợp lệ server-side. Cần xác minh/cấp lại online trước BOARD. | Dev / chờ native |
| PICK-07 | Một booking đặt 3 chỗ nhưng chỉ 2 người lên | BOARD cho toàn booking, tính cố định 3 chỗ; không nhập lại headcount. | Dev / chờ native |
| PICK-08 | Hủy và đón diễn ra đồng thời | Serialize dưới lock; lần chuyển state hợp lệ đầu tiên thắng. Không vừa hủy vừa BOARD thành công. | Dev / chờ native |
| PICK-09 | Khách hủy trước BOARD | Có thể thêm lý do. Trễ từ 15 phút so với giờ hẹn đủ điều kiện hủy không lỗi theo quy tắc đã chốt; không tự áp phạt trong giai đoạn đầu. | Dev / chờ native |
| PICK-10 | Đến đúng giờ hẹn không gặp khách | Sau arrival được xác minh và đến giờ hẹn có thể báo vắng ngay, không chờ thêm 5 phút. Đóng booking, thả ghế, thông báo hai bên. | Dev / chờ native |
| PICK-11 | Tài xế đến muộn, khách đã rời đi | Lưu giờ hẹn/arrival/GPS/lý do để admin xác minh. Báo vắng không tự kết luận khách có lỗi, không tự phạt/khóa. | Quy tắc đã chốt; công cụ tranh chấp cần xác minh |

PIN server lưu tại `boarding:code:<bookingId>` trong Redis dưới dạng `<generation UUID>:<4 số>`, TTL 24 giờ. App có bản sao theo user/booking để xem khi mất mạng. Không suy ra mã thuộc trip chỉ từ 4 số hoặc từ ảnh màn hình; phải đối chiếu booking ID và thời điểm.

## 9. Trả khách, hoàn tất chuyến và tiền

### 9.1 Nền tảng đã có và các bất biến

| ID | Tình huống / edge case | Cách xử lý / ràng buộc | Trạng thái |
|---|---|---|---|
| FARE-01 | Tính chi phí chặng | Chia tổng passenger-shared cost cho các booking đã BOARD theo số chỗ cố định trên interval liên quan; tài xế không nằm trong mẫu số. | Nền tảng có code; bản mở rộng đang triển khai |
| FARE-02 | Chặng không có khách / booking vắng hoàn toàn | Không tính phí hành trình cho khách vắng, không chia cho 0. Chỉ phê duyệt booking chưa đủ điều kiện chia chi phí thực tế. | Có nền tảng / chờ native |
| FARE-03 | Ghép khách không overlap | Không chia tiền cho khách ở chặng họ không đi; không tính occupancy toàn chuyến làm mẫu số chung. | Có nền tảng / chờ native |
| FARE-04 | Làm tròn tiền | Dùng đơn vị tiền chính xác và phân bổ xác định; không để tổng chia bị sai do cộng số thực tùy tiện. | Có nền tảng; tiếp tục kiểm chứng bản mới |
| FARE-05 | Admin đổi phí sau khi trip đăng | Phí nền tảng mặc định 10%, snapshot khi đăng; không sửa ngược trip đã có. Phí bị trừ khỏi thu nhập tài xế. | Có luồng |
| FARE-06 | Retry hoàn tất sau timeout | Refetch state chính thức; không tạo ALIGHT/hoàn tất/thu tiền hai lần hoặc suy ra thành công ở FE. | Dev / chờ native |

### 9.2 Quy tắc mới nhất đã chốt ngày 28/10 — chưa coi là hoàn tất

Các dòng dưới đây thuộc thiết kế hoàn tất hành trình được duyệt. Workspace đang có thay đổi implementation chưa commit; tài liệu không xác nhận chúng đã qua toàn bộ test, đã chạy migration hoặc đã xuất hiện trên app.

| ID | Tình huống / edge case | Quy tắc được duyệt | Trạng thái |
|---|---|---|---|
| SETTLE-01 | Tài xế xác nhận “Trả khách” bình thường | Ghi ALIGHT ngay, chốt tiền booking và gửi số tiền phải trả cho khách; thu hồi tracking. Không chờ thu tiền mới ghi nhận đã xuống xe. | Đang triển khai |
| SETTLE-02 | Tài xế đã nhận tiền | Owner driver xác nhận “Đã thanh toán” riêng; lưu người xác nhận/thời gian, không ALIGHT lại hoặc tính lại giá. | Đang triển khai |
| SETTLE-03 | Khách tự bấm đã trả / tài xế chưa xác nhận | Khách không có nút demo tự đánh dấu đã thanh toán. Chỉ xác nhận của tài xế chủ chuyến hoặc provider hợp lệ mới chứng minh receipt. | Đang triển khai / provider tương lai |
| SETTLE-04 | Còn khoản “Chưa thu” khi hết chuyến | Cho hoàn tất khi nghiệp vụ vận hành đã xong. Giữ tiền đã chốt; owner có thể xác nhận thu ở chi tiết chuyến đã kết thúc. Không khôi phục GPS. | Đang triển khai |
| SETTLE-05 | Đã trả khách nhưng tài xế quên ghi đã thu | Không tự kết luận khách không trả, không tự phạt/miễn nợ; giữ trạng thái chờ xác nhận. | Quy tắc đã chốt |
| SETTLE-06 | Khách tự nguyện xuống sớm | Cần đồng ý với điểm xuống, số tiền và nghĩa vụ trên phần tuyến còn lại đã đặt, cộng xác nhận xuống xe của tài xế. Không giả đồng ý từ GPS hoặc mất mạng. | Đang triển khai |
| SETTLE-07 | Khoản xuống sớm đã được chốt, sau đó có khách khác lên | Không tính lại khoản đã chốt. Nghĩa vụ đã chốt bù chi phí interval còn lại; người lên sau chỉ chia phần chi phí chưa được bù. | Đang triển khai |
| SETTLE-08 | Nghĩa vụ xuống sớm chưa được thu | Vẫn được dùng làm coverage theo thiết kế; đòi tiền từ booking gốc, không đẩy nợ sang khách đang đi. | Đang triển khai |
| SETTLE-09 | Booking được coverage toàn bộ, tiền bằng 0 | Hiện “Không cần thanh toán”, không tạo receipt giả/không gọi provider, không thu thêm phí nền tảng trùng; vẫn cần driver xác nhận ALIGHT. | Đang triển khai |
| SETTLE-10 | Tài xế ép khách xuống | Không tự gắn nhãn tự nguyện để tính nghĩa vụ phần tuyến còn lại; cần luồng xác minh riêng, giữ an toàn vật lý. | Ranh giới đã chốt / xử lý ngoại lệ cần chốt |
| SETTLE-11 | Xe hỏng buộc dừng chuyến | Khách còn onboard được miễn phí booking; khách chưa BOARD không nợ tiền chuyến. Lưu bằng chứng và thông báo, không tự kết luận lỗi tài xế. | Đang triển khai |
| SETTLE-12 | Xe hỏng sau khi khách khác đã ALIGHT | Giữ nguyên tiền đã chốt và receipt/receivable của khách đã xuống, kể cả “Chưa thu”. Không tự hoàn tiền hoặc xóa nợ. | Đang triển khai |
| SETTLE-13 | Lỗi giữa ghi ALIGHT, chốt tiền và thông báo | Cùng transaction: rollback toàn bộ nếu tính tiền/ghi dữ liệu lỗi. Không có ALIGHT chính thức nhưng thiếu tiền chốt tương ứng trong operation mới. | Thiết kế; cần regression/native acceptance |
| SETTLE-14 | Mất kết nối lúc đồng ý xuống sớm / báo xe hỏng | Không ghi thành công chỉ ở client, không bịa đồng ý/vị trí/receipt. Refetch kết quả server; an toàn xuống xe không phụ thuộc app. | Thiết kế; cần regression/native acceptance |
| SETTLE-15 | Driver chưa nộp phí nền tảng | Không chặn hoàn tất hành trình. Thu tiền khách và đối soát phí là hai luồng riêng. | Đã chốt; remittance hoãn |

Không có ví nội bộ/escrow. Thanh toán MoMo/VietQR tích hợp cần xác minh qua provider; không tuyên bố đã tích hợp chỉ vì có bảng payments trong DBML. Weekly fee reconciliation là hướng tương lai: tuần thứ Hai–Chủ nhật, chốt thứ Hai 00:00, hạn cuối thứ Tư theo giờ Việt Nam; chưa triển khai thu phí/nhắc nợ/chế tài quá hạn trong scope hiện hành.

## 10. Đánh giá tài xế / khách

| ID | Tình huống / edge case | Cách xử lý / ràng buộc | Trạng thái |
|---|---|---|---|
| REVIEW-01 | Khách vừa được xác nhận trả | Đủ điều kiện mời đánh giá sau ALIGHT; popup tùy chọn, có thể để sau. | Dev / chờ native |
| REVIEW-02 | Không chọn sao nhưng bấm gửi | Yêu cầu chọn sao rõ ràng; không tự lưu mặc định 5 sao thay khách. Comment/tag là tùy chọn. | Dev / chờ native |
| REVIEW-03 | Một booking nhiều chỗ | Đánh giá người đứng tên booking; không tạo tài khoản/đánh giá từng người vô danh trong nhóm. | Dev / chờ native |
| REVIEW-04 | Driver kết thúc chuyến | UI cho đánh giá riêng từng booking đủ điều kiện, có thể gom trong một màn batch. | Dev / chờ native |
| REVIEW-05 | Booking hủy hoặc vắng | Không đủ điều kiện review hành trình chỉ vì từng được xác nhận. | Dev / chờ native |
| REVIEW-06 | Gửi trùng hoặc review booking người khác | Server kiểm tra quyền, điều kiện BOARD/ALIGHT/completion tương ứng và uniqueness. | Dev / chờ native |
| REVIEW-07 | Push mới đến khi đang viết comment | Không đóng popup hoặc làm mất draft; query lời mời refresh theo event/focus, không polling riêng. | Dev / chờ native |

## 11. Inbox, push, BullMQ và phục hồi lỗi

| ID | Tình huống / edge case | Cách xử lý / ràng buộc | Trạng thái |
|---|---|---|---|
| NOTI-01 | Booking đổi state thành công | Ghi inbox cho cả khách và tài xế, kể cả người thao tác; nội dung theo vai trò, chặng khách, giờ hẹn Việt Nam, số chỗ và nguyên nhân thật. | Có code / cần schema đúng |
| NOTI-02 | Ghi thông báo lỗi trong transaction nghiệp vụ | State và inbox/outbox cùng rollback; không có business commit nhưng mất ý định gửi theo luồng mới. | Đã kiểm chứng local |
| NOTI-03 | Commit xong nhưng API chết trước enqueue | PostgreSQL outbox giữ intent; scanner độc lập phục hồi. | Đã kiểm chứng local |
| NOTI-04 | Luồng bình thường | Enqueue ngay sau commit, worker nhận job ngay; không đợi scanner 30 giây. | Đã kiểm chứng local |
| NOTI-05 | Redis mất job / job cũ còn trạng thái failed | Reconcile queue state với outbox, không đặt lại attempt budget trong DB. | Đã kiểm chứng local |
| NOTI-06 | Hai worker cùng nhận / lease hết hạn | Claim có khóa và fence; sender cũ không ghi đè kết quả của owner mới. Lease 120 giây, có heartbeat. | Đã kiểm chứng local |
| NOTI-07 | Một thiết bị nhận thành công, thiết bị khác lỗi | Lưu riêng từng kết quả, chỉ retry thiết bị chưa có kết quả terminal; tối đa 5 lượt gửi/device/generation. | Đã kiểm chứng local |
| NOTI-08 | Rate limit / provider lỗi tạm thời | Backoff từ 2 giây có jitter, tôn trọng Retry-After; credential/config lỗi cần vận hành xử lý. SDK có thể tự retry HTTP bên trong một lượt gửi worker. | Có code / kiểm chứng mock-local |
| NOTI-09 | Token hết hiệu lực / thiết bị đổi tài khoản | Prune invalid token, kiểm tra chủ token trước gửi; không gửi lịch sử tự động sang thiết bị đăng ký mới sau intent. | Có code / kiểm chứng local |
| NOTI-10 | Push “chờ duyệt” đến sau khi đã duyệt/hủy | Bỏ qua hành động lỗi thời dựa state hiện tại; inbox lịch sử vẫn còn. Push quá 24 giờ không tiếp tục gửi. | Có code / kiểm chứng local |
| NOTI-11 | Firebase đã nhận nhưng crash trước lưu kết quả | Có thể gửi lặp; hệ thống là at-least-once, không cam kết exactly-once hoặc người dùng đã đọc. | Giới hạn đã biết |
| NOTI-12 | Hết retry | DB giữ trạng thái thất bại; BullMQ giữ failed job tối đa 7 ngày/10.000 job. Có service replay kiểm tra admin và lý do; chưa có admin UI/API public cho replay. | Có code / kiểm chứng local |
| NOTI-13 | App đang mở / background / mất push | Foreground refresh query và xét quyền hiển thị popup; background là system notification. Mất push khôi phục khi focus/foreground/refresh; không ép modal lên app khác. | Cần native acceptance |
| NOTI-14 | Chuyển khỏi queue booking cũ | Runtime chỉ notification-push. Đã từng thấy 1 failed job legacy được giữ nguyên; cần kiểm tra lại trước cutover, không coi số đó là dữ liệu realtime ngày hôm nay. | Yêu cầu triển khai |

## 12. Cấu hình, dữ liệu và các phần chưa hoàn chỉnh

| ID | Tình huống / edge case | Cách xử lý / ràng buộc | Trạng thái |
|---|---|---|---|
| CFG-01 | Thiếu row setting | Dùng default có kiểu và validation. Row sai hoặc DB lỗi phải báo lỗi, không âm thầm thay bằng default. | Có luồng |
| CFG-02 | Người không phải admin sửa setting | Từ chối; admin update transaction, key/field do backend sở hữu, không ghi key tùy ý. | Có luồng |
| CFG-03 | Đổi setting làm thay lịch/giá trip cũ | Giữ snapshot/giá/lịch đã đăng; policy mới không tự ghi lại lịch sử. | Có luồng |
| CFG-04 | Copy DBML thành SQL bootstrap | Không làm: DBML gồm tương lai và không thay được migration/constraint/trigger. Kiểm tra history và nâng schema đúng thứ tự. | Quy tắc vận hành |
| FUT-01 | Wishlist giảm giá cho khách quen | Thiết kế có driver_passenger_preferences; booking có discount fields và nền tảng tính giảm. Chưa đủ migration/API/tự áp ưu đãi để gọi là full feature. | Thiết kế / chưa đủ luồng |
| FUT-02 | Tự sinh chuyến định kỳ | Có thiết kế cửa sổ tomorrow → today+7 theo thứ được chọn; chưa coi là recurring engine đã triển khai. | Thiết kế |
| FUT-03 | Tự kết luận lỗi, phạt khách vắng / xe hỏng | Không tự suy ra từ report, GPS hoặc trạng thái chưa thu; công cụ xác minh/tranh chấp cần scope riêng. | Không tự động hỗ trợ |
| FUT-04 | Sửa receipt, trả một phần, hoàn tiền tự động | Không suy ra có xử lý trọn luồng từ schema; correction/dispute/refund cần thiết kế và evidence provider. | Chưa chốt đủ / chưa đủ luồng |
| FUT-05 | Điều hướng/GPS background | Phạm vi hiện hành foreground-only; không cam kết navigation nền như ứng dụng gọi xe thương mại. | Chưa hỗ trợ trong scope |

## 13. Danh sách ưu tiên nghiệm thu hai máy ảo

Các ô sau là checklist đề xuất; **chưa tick nghĩa là tài liệu này không xác nhận đã nghiệm thu**.

- [ ] Tạo booking thủ công và auto-approval; inbox/push đúng hai bên, một card cho một trip.
- [ ] Hai request tranh ghế overlap; request không overlap vẫn giữ được khả năng duyệt.
- [ ] Preview stale, retry cùng clientRequestId, retry conflict khác payload.
- [ ] Start ở sát biên −15 phút / +15 phút; cạnh tranh với lifecycle job.
- [ ] PENDING cũ được duyệt khi xe đang chạy: còn hạn, GPS đáng tin, chưa qua pickup.
- [ ] Đối chiếu PIN theo đúng booking ID giữa app và Redis; đúng PIN/0 đầu/sai 5 lần/Redis mất dữ liệu.
- [ ] Hủy tranh chấp BOARD; báo vắng khi tài xế đến đúng giờ và khi đến trễ, không tự phạt.
- [ ] Khách không còn quyền GPS ngay sau ALIGHT/hủy/vắng/kết thúc; API cũng từ chối.
- [ ] Không poll khi active list rỗng; refresh focus/push không phá review draft.
- [ ] Hoàn tất luồng mới ALIGHT → thông báo tiền → driver receipt, kể cả receipt sau khi trip completed.
- [ ] Xuống sớm có consent, coverage một phần/toàn bộ, tiền 0, xe hỏng khi còn khách trên xe.
- [ ] Lỗi mạng/timeout và retry không tạo trùng receipt/fare/ALIGHT/thông báo.

## 14. Nguồn và giới hạn

- [Master context Backend](../ROUTESHARE_MASTER_CONTEXT.md) và [master context workspace](../../ROUTESHARE_MASTER_CONTEXT.md): quy tắc, lịch sử quyết định và trạng thái tính năng.
- [Danh mục system settings](system-settings-catalog.md): default, validation và consumer hiện hành.
- [Hướng dẫn nâng schema](database-schema-and-upgrade.md): migration và read-only checks.
- [Thiết kế active-trip](superpowers/specs/2026-10-22-active-trip-operations-design.md).
- [Thiết kế outbox](superpowers/specs/2026-10-26-notification-push-outbox-design.md) và [execution ledger](superpowers/plans/2026-10-26-notification-push-outbox-progress.md): bằng chứng kiểm chứng local, không thay native acceptance.
- [Thiết kế hoàn tất hành trình ngày 28/10](superpowers/specs/2026-10-28-journey-completion-fare-settlement-design.md): nguồn cho luồng SETTLE mới, ưu tiên hơn ghi chú thanh toán cũ.

Tài liệu được tổng hợp từ master/design và các đối chiếu source liên quan, không phải audit toàn bộ ứng dụng. Không đọc/chạy migration vào DB ứng dụng, không gửi push thật, không chỉnh source nghiệp vụ và không commit/push khi tạo tài liệu này. Khi code/thiết kế thay đổi, cập nhật nhãn trước khi dùng làm cam kết demo hoặc production.
