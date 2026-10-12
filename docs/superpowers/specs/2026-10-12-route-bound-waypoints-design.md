# Chọn điểm nghỉ theo tuyến đã xác nhận

Ngày: 12/10/2026. Trạng thái: thiết kế đã duyệt, đã triển khai và được người dùng review; được yêu cầu commit/push ngày 12/10/2026.
Phân loại: thay đổi phối hợp FE/BE và hợp đồng GraphQL trên luồng đăng chuyến hiện có.

## 1. Mục tiêu và phạm vi đã thống nhất
- Tài xế xác nhận tuyến trước khi thêm điểm nghỉ. Map chọn điểm nghỉ phải thấy tuyến và vùng được chọn.
- Admin cấu hình khoảng cách ngắn nhất từ điểm nghỉ tới tuyến; mặc định 1 km. Không phải số km vòng thêm, không dùng bán kính tìm kiếm hành khách.
- Dùng tuyến gốc A–B cố định cho mọi điểm nghỉ; tuyến qua các điểm nghỉ dùng tính đường di chuyển, ETA và lịch cuối.
- Hiện giờ đến và cho chọn giờ rời rõ ràng sau khi thêm điểm nghỉ. Tối đa 5 điểm; giới hạn nghỉ hiện có mặc định 30 phút.
- Đợt này chỉ làm tài xế tạo chuyến. Không gợi ý POI, AI, booking hay chọn điểm nghỉ làm điểm đón cho hành khách.
- Hoàn tất mọi bổ sung trong draft. Sau tạo thành công không bổ sung điểm nghỉ/lịch trình; không thay nghiệp vụ hủy hoặc lifecycle hiện có.

## 2. Luồng giao diện Android
Giữ wizard 4 bước, điều chỉnh nội dung thay vì thêm nhiều màn hình:
1. Phương tiện, ghế, hành lý và chế độ duyệt như hiện tại.
2. Chọn A/B và ngày/giờ xuất phát; bấm xem tuyến, xác nhận tuyến Goong trả về. Trước khi xác nhận không mở thêm điểm nghỉ. Không bổ sung chọn giữa nhiều tuyến thay thế trong đợt này.
3. Map tuyến và danh sách điểm nghỉ, giá chia sẻ. Nút thêm điểm mở picker có tuyến tham chiếu, A/B và các điểm nghỉ đã chọn. Sau thêm/sửa/xóa/đổi thứ tự, cập nhật tuyến di chuyển và ETA. Mỗi điểm có giờ đến, nút “Chọn giờ rời”, và lựa chọn rõ ràng “Đi tiếp ngay khi đến”. Không bắt buộc nghỉ nếu tài xế không chọn giờ khác.
4. Tổng hợp tuyến, ngày/giờ, toàn bộ điểm nghỉ/giờ đến–rời, giờ kết thúc, ghi chú và đăng chuyến. Có lối quay lại chỉnh, chặn đăng nếu thiếu dữ liệu/hết hiệu lực/lỗi lịch.

Giữ default ngày mai 07:30 như hiện tại, hiển thị cho tài xế xác nhận ở bước 2. Bước 4 có thể quay lại sửa giờ; không âm thầm đổi giờ rời đã chọn.
Đổi A/B làm mất xác nhận tuyến gốc và vô hiệu tuyến cuối. Giữ các điểm/giờ trong draft; sau xác nhận tuyến mới kiểm tra lại tất cả, đánh dấu lỗi và yêu cầu sửa/xóa điểm sai.
Chỉ đổi ngày/giờ thì giữ tuyến gốc và geometry chặng, tính lại ETA cục bộ; giờ rời sai chặn đăng. Không gọi Directions do đổi giá/panel/giờ.
Không tự sắp xếp các điểm theo vị trí: thứ tự là lựa chọn của tài xế, preview thể hiện đường đi thật.

## 3. Picker trực quan
- Tô tuyến gốc và dải vùng hợp lệ theo giới hạn admin; đây là vùng địa lý, không phải đường rộng theo pixel.
- Mở lần đầu fit cả tuyến theo padding bottom sheet; nút xem tuyến đưa camera trở lại tuyến. Không remount map khi kéo panel.
- Điểm nghỉ dùng ghim đánh số; A xanh/B đỏ và chấm vị trí user giữ nguyên. Không dùng A cho điểm nghỉ.
- Ghim trong vùng: xanh, “Cách tuyến khoảng 350 m · Có thể chọn”. Ngoài vùng: đỏ, “Cách tuyến khoảng 1,3 km · Tối đa 1 km”, khóa xác nhận.
- Nét đứt nối ghim tới vị trí gần nhất trên tuyến chỉ thể hiện khoảng cách; không vẽ thành đường xe sẽ đi.
- Cho pan/zoom ra ngoài vùng, không kéo ghim về tuyến hoặc tự sửa tọa độ người dùng.
- Kiểm tra cục bộ theo vị trí ghim thực tế, không nhầm camera center khi có padding. Cập nhật có throttle khi chuyển động và chốt lại tại camera idle. Chặn xác nhận khi map đang chuyển động hoặc resolving.
- Chọn địa chỉ qua tìm kiếm cũng phải kiểm tra khoảng cách, không có lối bỏ qua bằng autocomplete. Reverse geocode chỉ theo lựa chọn ổn định, không gọi Directions/DB theo từng frame.
- Khoảng cách FE là ước lượng hỗ trợ chọn; BE là quyết định cuối, nhất là điểm sát ranh giới. Lỗi BE tiếng Việt giữ draft để tài xế sửa, không âm thầm chấp nhận sai giới hạn.
- Dải hợp lệ không chứng nhận nơi được phép dừng đỗ. Tài xế chịu trách nhiệm vị trí an toàn/hợp pháp.

## 4. Cấu hình tập trung
Field GraphQL đề xuất: maxWaypointDistanceMeters; key nội bộ: trip.max_waypoint_distance_meters.
Mặc định 1000 m. Đề xuất miền admin 100–5000 m, số nguyên; UI biểu diễn km. Miền này là lựa chọn thiết kế chờ duyệt, không phải giới hạn đã tồn tại trong code.
Thêm vào registry/AppSettings/UpdateSystemSettingsInput hiện có; kiểm tra ADMIN và transaction như trước. Client không query key DB.
Thiếu dòng dùng mặc định; giá trị hỏng hoặc lỗi DB báo lỗi, không dùng fallback để tiếp tục đăng.
Một migration seed key mới ON CONFLICT DO NOTHING; không thêm bảng mới, không tự chạy trên Azure trong giai đoạn thiết kế/kế hoạch.
Chính sách mới kiểm tra các draft/create mới; không sửa chuyến đã đăng. Admin thay giới hạn thì vùng picker phải được nạp lại theo cấu hình mới, giữ tọa độ/giờ và báo lỗi nếu draft không còn hợp lệ.

## 5. Tuyến gốc do BE cấp và kiểm tra khoảng cách
Không tin polyline, corridor hay khoảng cách do client gửi.
BE cấp baselineRouteId ngẫu nhiên gắn user JWT, tọa độ A/B chính xác và profile routing hiện có; Redis giữ geometry gốc và thời điểm hết hạn 24 giờ. Mỗi user chỉ giữ một baseline đang hoạt động (key theo user, value có id); chuẩn bị tuyến mới thay baseline cũ để không tích lũy draft vô hạn. Draft ở thiết bị khác có id cũ phải xác nhận lại; hỗ trợ nhiều draft đồng thời chưa thuộc phạm vi. Khi gia hạn phải xác nhận lại tuyến, không thay geometry âm thầm.
FE giữ id và geometry BE trả. Tất cả điểm trong một draft dùng cùng id, thêm điểm không đổi baseline. Đổi A/B hoặc profile khiến id cũ không còn phù hợp.
BE xác minh ownership, tồn tại, TTL và endpoints trước khi preview/create với waypoints. Không cho dùng id của người khác. Không ghi id/geometry user vào log.
Từ geometry gốc, PostGIS ST_Buffer trên geography tạo vùng mét, chuyển GeoJSON cho map; cache theo baseline id + khoảng cách cấu hình. Không dùng buffer pixel hoặc buffer độ kinh/vĩ độ.
BE kiểm tra tối đa 5 điểm bằng một truy vấn tham số hóa ST_DWithin(point::geography, line::geography, limitMeters), kèm khoảng cách để báo lỗi. Không load danh sách trips và không gọi SQL lúc người dùng lia map.
Vùng render có thể Polygon hoặc MultiPolygon, phải hỗ trợ cả hai; không đơn giản hóa geometry dùng làm nguồn kiểm tra authoritative.
Điểm đúng giới hạn được phép. Tọa độ sai/rỗng, line không hợp lệ, Redis/DB lỗi: báo lỗi tiếng Việt và chặn hành động liên quan; không chuyển sang tuyến đường thẳng/provider khác.
Kiểm tra khoảng cách trước khi gọi multi-leg Directions và trước transaction tạo chuyến. Giữ các khóa tài xế/xe, chống trùng lịch và lưu nguyên tử đã có.
Sau xác nhận tuyến, preview/create không có điểm nghỉ có thể dùng geometry/duration baseline. Không yêu cầu baseline đối với client cũ không gửi waypoints; request có waypoints bắt buộc baseline để chặn bypass.
Không cần lưu baseline vào bảng riêng: nó chỉ phục vụ draft/validation trước khi đăng; route cuối và lịch bất biến vẫn lưu trong trips/trip_stops/trip_route_legs hiện có.

## 6. Hợp đồng và tổ chức code
- Thêm query JWT prepareTripBaseline(origin, destination): baselineRouteId, expiresAt, route points/polyline/metrics, maxWaypointDistanceMeters và allowedAreaGeoJson. GeoJSON là JSON string có cấu trúc Feature/Polygon hoặc MultiPolygon được kiểm tra trước render.
- Thêm query JWT tripBaseline(baselineRouteId) lấy lại cùng geometry và vùng theo policy hiện tại; không âm thầm refresh TTL.
- Thêm baselineRouteId optional vào preview/create DTO; service bắt buộc khi waypoints không rỗng. Chỉ chủ draft được truy xuất baseline, không có mutation client userId.
- Maps: TripBaselineService quản lý cache/ownership và geometry; route-proximity service dùng truy vấn PostGIS; Trips preview/create gọi các service này, resolver chỉ dịch request.
- FE: tách baseline khỏi routeData của tuyến đi qua điểm nghỉ; thêm hook quản lý baseline/xác nhận/version; picker nhận route context optional để không đổi picker A/B/tìm chuyến hiện có.
- Native map tái sử dụng GeoJSONSource/Layer của SDK hiện tại cho corridor/nét đứt. Không lazy require SDK, không thêm Expo Go workaround/dependency native.
- Preview lịch/StopDeparturePicker hiện có được tái sử dụng. Thay điểm/thứ tự gọi routing sau hành động xác nhận, không theo pan; response cũ không ghi đè draft mới. Nhiều thao tác nhanh chỉ kết quả version hiện tại được dùng.
- Android là mục tiêu nghiệm thu; web/iOS không mở rộng UX, giữ tương thích props hiện có và typecheck.

## 7. Lỗi và phục hồi
Hết hạn baseline: giữ draft, đưa về xác nhận tuyến. Mất mạng/cấu hình/maptiles: hiện thông báo tiếng Việt và retry; không mất các điểm/giờ.
Một điểm ngoài vùng khiến preview/create bị từ chối với số điểm và khoảng cách, không tự bỏ điểm. Sau lỗi quyền/eligibility/policy trên create vẫn giữ draft và nạp cấu hình mới.
Giờ rời vượt ETA + giới hạn nghỉ hoặc trước ETA: giữ giờ người dùng chọn, hiện lỗi từng điểm, chặn đăng. Không cộng nghỉ hai lần.
Không tự cập nhật chuyến đã đăng khi admin thay setting. Không thêm API chỉnh/bổ sung itinerary sau create.

## 8. Trade-off và rủi ro tiến độ
Ưu tiên baseline tạm trong Redis và kiểm tra PostGIS vì hệ thống đã có cả hai; giữ chính xác tuyến đã nhìn thấy, không thêm service/dependency mới. Đổi hợp đồng FE/BE và trường hợp hết hạn là chi phí chính.
Tính lại tuyến A/B mỗi lần tạo đơn giản hơn nhưng provider có thể trả geometry khác tuyến đã xác nhận; không chọn làm chuẩn. Tin polyline FE nhẹ hơn nhưng có bypass nên loại.
Không chọn AI/POI ở đợt này: tiết kiệm quota và thời gian, tài xế vẫn tự tìm/chọn điểm nghỉ.
Rủi ro chính là render corridor tuyến dài, đo ghim theo padding và policy đổi trong draft; ưu tiên test hình học, giới hạn query, smoke Android. Không mở booking/seat/settlement để giữ phạm vi phù hợp nhóm 4–5 người và mốc 03/2027.
Giới hạn 1 km không bảo đảm chỉ vòng thêm 1 km hoặc không quay đầu; preview tuyến thật cho tài xế tự đánh giá. Kiểm soát tổng vòng đường/thứ tự tiến dọc tuyến là tính năng khác, chưa bổ sung.

## 9. Nghiệm thu và kiểm thử
- Không có tuyến xác nhận thì không mở thêm điểm nghỉ, kể cả qua handler hoặc callback cũ.
- Test khoảng cách tới đoạn giữa hai vertices, đúng biên/ngoài biên, tuyến cong/gấp khúc, tuyến dài, Polygon/MultiPolygon và tọa độ sai; không chỉ đo tới waypoint gần nhất.
- Hai điểm liên tiếp gần tuyến đã vòng nhưng xa tuyến gốc phải bị từ chối; đổi A/B buộc xác nhận lại.
- Test baseline cross-user, hết hạn, endpoint mismatch, Redis lỗi; giả mạo polyline/khoảng cách không được tin.
- Test setting thiếu/corrupt/admin role/giới hạn; BE từ chối create nếu policy mới làm draft sai.
- Test thêm/sửa/xóa/đổi thứ tự, autocomplete/map cùng kiểm tra; response cũ bị bỏ; pan không gọi Directions/DB.
- Ví dụ A 08:00 -> đến điểm nghỉ 08:30 -> rời 08:45 -> đi tiếp 45 phút -> đến đích 09:30. Thay giờ xuất phát làm giờ rời sai thì chặn đăng, không sửa ngầm.
- Android dev-build smoke: thấy tuyến/vùng/ghim, chọn trong/ngoài, quay về toàn tuyến, bottom sheet 14/50/90, GPS/pan, mở/hủy picker nhiều lần, quay lại draft và đăng. Không tuyên bố device smoke pass nếu không chạy.
- Tests targeted local, typecheck/lint và BE build; không full-suite Azure. Server/Metro do agent chạy phải tắt sau kiểm tra; không tự chạy migration hay push/merge trong giai đoạn thiết kế.
