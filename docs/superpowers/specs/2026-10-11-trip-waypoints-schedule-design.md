# Điểm dừng và giờ rời trong luồng tạo chuyến

Ngày: 11/10/2026. Trạng thái: người dùng đã duyệt thiết kế ngày 11/10/2026; đợt A đã triển khai trên nhánh feature, chưa merge; đợt B chưa triển khai.

## 1. Nghiệp vụ đã thống nhất
- RouteShare chia sẻ chuyến đi có sẵn; tài xế chọn nơi ghé/nghỉ tùy chọn khi đăng chuyến. Điểm dừng nghỉ không phải danh sách điểm khách bắt buộc đón/trả.
- Khách có thể chọn điểm đón/trả khác dọc tuyến. Hệ thống kiểm tra phù hợp tuyến/chiều đi; tài xế chịu trách nhiệm nơi dừng an toàn, hợp lệ. Không xây bộ kiểm tra luật dừng đỗ tự động.
- Bật tự động duyệt: booking đáp ứng điều kiện đặt chỗ được duyệt tự động, kể cả điểm khách tự chọn. Thủ công: tài xế preview rồi duyệt/từ chối. Không thêm bước duyệt địa điểm riêng hoặc ngoại lệ dựa trên điểm dừng nghỉ.
- Hệ thống tính giờ đến dự kiến; tài xế chọn giờ rời điểm dừng, không nhập thời lượng dừng. Giới hạn cấu hình admin mặc định 30 phút mỗi điểm; độc lập buffer chống trùng lịch 30 phút.
- Dừng nghỉ phải cộng vào ETA phía sau và giờ kết thúc chuyến. Đón/trả không tự động tạo một khoảng nghỉ 30 phút.

## 2. Hiện trạng đã kiểm tra
- BE: CreateTripInput có waypoints; TripStop có plannedArrivalTime và plannedDepartureTime. TripsService chỉ routing origin -> destination, nội suy đều ETA waypoint theo thứ tự và đang lưu giờ rời bằng giờ đến.
- RoutingService.computeRoute nhận hai tọa độ, có Redis cache và trả quãng đường/thời gian/polyline. Chưa có contract tuyến nhiều điểm.
- FE usePublishTrip chỉ giữ origin/destination; bước 2 chọn địa chỉ/map, bước 3 preview/giá, bước 4 chọn ngày giờ khởi hành.
- Search hiện ghép cặp trip_stops bằng PostGIS, không hỗ trợ mọi vị trí giữa các mốc. Bộ lọc availableSeats toàn chuyến chưa thay thế được kiểm tra ghế theo đoạn.
- Trong src/modules đã kiểm tra chưa có module settings/booking thực thi. System config đợt 1 hiện có spec/plan; module booking, transaction giữ ghế và quyết toán không được coi là đã có.

## 3. Chia phạm vi
### Đợt A — thiết kế chi tiết trong tài liệu này
Tạo chuyến có điểm dừng nghỉ, tuyến nhiều chặng, ETA/giờ rời và giới hạn cấu hình. Đây là feature có thể kiểm thử độc lập; không tuyên bố đã cung cấp booking dọc tuyến.
### Đợt B — thiết kế riêng tiếp theo
Matching điểm khách chọn dọc tuyến, xác định thứ tự/vị trí trên tuyến, ETA đón/trả, booking tự động/thủ công, ghế và chi phí theo đoạn. Trước khi lập plan đợt B phải chốt cách lưu vị trí, xử lý tuyến lặp/giao cắt và contract booking; không nhét việc xây cả module booking vào một task sửa TripsService.
Hai đợt cùng phục vụ nghiệp vụ đã chốt; triển khai đợt A không thay mục tiêu đón/trả dọc tuyến bằng việc chỉ đón/trả tại mốc nghỉ.

## 4. Luồng FE đề xuất — đợt A
- Giữ wizard 4 bước. Bước 2: xuất phát, danh sách điểm dừng nghỉ theo thứ tự, điểm đến. Thêm/xóa/đổi thứ tự; dùng chung tìm địa chỉ và chọn map hiện có.
- Bước 3: preview tuyến thực sự qua các điểm, quãng đường và giá theo công thức hiện hành; không thay công thức chia chi phí trong feature này.
- Bước 4: chọn ngày giờ khởi hành trước; hiện danh sách điểm dừng cùng giờ đến dự kiến và bộ chọn giờ rời. Mặc định giờ rời bằng giờ đến, tài xế có thể chọn muộn hơn trong giới hạn.
- Ví dụ: xuất phát 08:00; chặng 1 mất 30 phút -> đến điểm nghỉ 08:30; rời 08:45; chặng 2 mất 40 phút -> đến điểm tiếp theo 09:25.
- Hiển thị rõ đây là giờ dự kiến, cả ngày và giờ nếu qua nửa đêm. Không có ô nhập “dừng bao nhiêu phút”. Chỉ có thể hiện thông tin chờ được suy ra từ hai mốc thời gian.
- Sửa địa chỉ/thứ tự: vô hiệu hóa route preview và bỏ kết quả routing cũ đến muộn. Sửa giờ rời/ngày giờ xuất phát: tính lại lịch bằng dữ liệu chặng đã có, không gọi lại routing chỉ vì thay giờ.
- Khi ETA đổi: giữ giờ rời do tài xế chọn nếu vẫn hợp lệ; giờ rời không còn hợp lệ được đánh dấu và chặn đăng cho đến khi chọn lại. Giá trị mặc định chưa được tài xế sửa đi theo ETA mới. Không âm thầm đổi giờ hẹn đã chọn.
- Tất cả labels, validation và lỗi bằng tiếng Việt; Android ưu tiên, không mở rộng công việc web/iOS ngoài khả năng dùng lại component.

## 5. Tính tuyến và lịch — BE quyết định
- Danh sách có thứ tự [origin, waypoint1, ..., waypointN, destination]. Tính từng cặp liên tiếp bằng Goong qua RoutingService hiện có, ghép geometry/polyline và cộng distance/duration; không dùng đường thẳng khi routing thất bại.
- Lưu dữ liệu từng chặng gồm thứ tự, geometry, distanceMeters, durationSeconds; đây là dữ liệu di chuyển, không phải booking_segments và không chứa availableSeats tĩnh.
- ETA_i = giờ rời điểm trước + durationSeconds của chặng trước. Với điểm nghỉ: ETA_i <= giờ rời_i <= ETA_i + maxStopWaitMinutes * 60 giây. Chặn thời gian không hợp lệ/thiếu ngày, không lấy giờ đến từ FE làm sự thật.
- Điểm xuất phát: arrival/departure bằng giờ khởi hành. Điểm cuối: arrival/departure bằng ETA cuối. Tổng thời lượng chuyến tính từ khởi hành đến ETA cuối, gồm thời gian nghỉ; thời lượng di chuyển mỗi chặng vẫn tách riêng.
- Kiểm tra trùng lịch tài xế/phương tiện bằng giờ kết thúc đã cộng nghỉ. Lưu trip, stops, dữ liệu chặng và giá trong cùng transaction; gọi routing trước transaction để không giữ khóa trong lúc chờ mạng.
- Giữ nguyên auth/eligibility và trip lifecycle events. Không thêm domain events cho preview hay CRUD settings.

## 6. Contract và cấu hình đề xuất
- AppSettings thêm field typed maxStopWaitMinutes; FE không đọc key DB. Admin cập nhật qua SettingsService, không tạo relation từ trip/stop đến system_settings.
- Default 30 chỉ khi thiếu dòng; giá trị hỏng hoặc lỗi DB phải báo lỗi tiếng Việt theo nguyên tắc system config đã duyệt.
- Đã duyệt: maxStopWaitMinutes là số nguyên 1..1440; tối đa 5 điểm nghỉ/chuyến trong MVP để giới hạn routing và thao tác UI.
- Thêm input chuyên biệt cho waypoint chứa địa chỉ/tọa độ và plannedDepartureTime; giờ đến luôn do BE tính. Contract origin/destination hiện tại không bắt buộc giờ rời điểm nghỉ.
- Preview trả tuyến nhiều điểm và từng chặng; lịch preview và create dùng cùng bộ tính lịch, không nhân đôi quy tắc BE/FE. FE có thể hiển thị lịch nhanh nhưng create vẫn kiểm tra độc lập.
- Dùng một snapshot settings mỗi request; lưu giới hạn đã áp dụng cùng lịch chuyến. Admin đổi giới hạn không tự sửa chuyến đã đăng; chuyến đăng mới dùng cấu hình hiện hành.
- Nếu routing/cấu hình mới làm lịch FE không hợp lệ khi submit, từ chối có thông báo yêu cầu xem lại lịch; không tự đổi giờ rồi đăng chuyến.

## 7. Tương thích và an toàn
- Chuyến không có điểm nghỉ vẫn hoạt động như hiện tại; không bắt app cũ gửi thêm field bắt buộc. Không sửa lịch hoặc tự bịa dữ liệu chặng của chuyến cũ.
- Migration TypeORM cho dữ liệu chặng/snapshot, không synchronize production. Chuyến cũ chưa có dữ liệu chặng không được mặc nhiên coi là hỗ trợ matching dọc tuyến trong đợt B.
- Kiểm tra array, giới hạn số điểm, tọa độ hữu hạn/trong miền và date hợp lệ tại BE. Từ chối điểm liên tiếp trùng nhau; có thể ghé lại một điểm không liên tiếp, không cấm mọi tuyến vòng bằng validation đơn giản.
- Không suy ra nơi dừng hợp pháp từ route projection. Lời giải thích trách nhiệm tự động duyệt thuộc giao diện booking/toggle; không thêm auto/manual branch dựa trên waypoint.
- Công thức giá hiện hành không thay; nghỉ không tự sinh khoản phí theo phút.

## 8. Kiểm thử bắt buộc và tiêu chí nghiệm thu đợt A
- Routing 0/1/nhiều điểm, đúng thứ tự, cache phân biệt các chặng, ghép đủ tuyến, một chặng lỗi không tạo chuyến.
- Lịch: đi ngay, đúng giới hạn 30 phút, trước ETA, quá giới hạn, qua ngày, nhiều lần nghỉ cộng dồn; config mặc định/custom/hỏng và đổi giữa preview-submit.
- Trùng lịch kiểm tra giờ kết thúc có nghỉ; transaction không lưu dở khi lỗi; quyền tạo chuyến vẫn bắt buộc.
- FE: thêm/xóa/sắp xếp, route response cũ bị bỏ qua, giờ rời invalid chặn submit, thay giờ không routing lại; chuyến không waypoint không regression.
- Kiểm tra Android thực tế: mở lại picker, wizard back/next giữ draft, tuyến/marker rõ, chọn giờ qua ngày và lỗi mạng có thể thử lại.
- Tests cục bộ có mock routing/settings; integration PostGIS và transaction riêng khi thiết kế đợt B. Không chạy remote Azure suite cho chỉnh UI nhỏ.

## 9. Đánh đổi và phụ thuộc
- Ưu tiên routing từng chặng dựa trên code có sẵn thay vì thêm SDK/dịch vụ mới. Giá trị: ETA và tuyến đúng; nhược điểm: N+1 lần lookup routing, cần giới hạn điểm và dùng cache. Tối ưu multi-waypoint provider chỉ sau khi có bằng chứng cần thiết.
- So với nhập tự do giờ đến/đi, chọn giờ rời trong giới hạn giảm lịch sai, vẫn linh hoạt; đổi lại lịch có thể cần tài xế chọn lại khi sửa tuyến.
- Đợt A phụ thuộc hoàn thành SettingsModule theo plan system-config đã có. Đợt B có khối lượng lớn hơn vì booking chưa có; cần phân bổ riêng, không hứa hoàn thành trong một chỉnh sửa UI. Chia đợt giảm rủi ro tiến độ capstone 03/2027.
- Nhánh feat/* riêng FE/BE khi triển khai; commit theo thay đổi có thể xác minh; không gộp thay đổi Google sign-in/schema/scripts đang có vào feature này. Thực hiện inline theo quy tắc repo.

## 10. Kết quả review
Người dùng đồng ý thiết kế và các đề xuất trong tài liệu. Implementation plan chỉ triển khai đợt A; đợt B cần thiết kế kỹ thuật riêng trước khi thực hiện.
