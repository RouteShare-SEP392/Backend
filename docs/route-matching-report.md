# RouteShare — Thuật toán tìm chuyến phù hợp

**Mục tiêu.** Với mỗi chuyến đã đăng, chọn tối đa một cặp điểm đón P và trả Q có đủ ghế, đúng giờ và thuận chiều. Khách tự di chuyển từ nơi đi A đến P và từ Q đến đích B. Xe giữ nguyên lộ trình đã đăng.

```text
Khách     A ······ P ═════════════ Q ······ B
Tài xế    S ────── P ═════════════ Q ────── E
                   đoạn đi chung
```

## 1. Tìm cặp điểm hẹn trong một chuyến

1. **Lọc sơ bộ.** PostgreSQL/PostGIS dùng ST_DWithin trên hình học từng chặng để tìm các đoạn gần A hoặc B. Trước khi giới hạn ứng viên, chỉ xét chuyến PUBLISHED phù hợp thời gian, có đủ ghế công bố và đúng nhóm phương tiện. Bộ lọc ô tô bao gồm cả CAR_4_SEATS và CAR_7_SEATS. Bộ lọc tất cả bỏ qua điều kiện loại xe. Với khách đăng nhập, loại chuyến của chính họ và chuyến đã có đặt chỗ xác nhận hoặc yêu cầu còn hiệu lực.
2. **Sinh ứng viên.** Chuyến dọc lộ trình dùng phép chiếu lên các cạnh của đường đi và giữ các cực tiểu khoảng cách cục bộ. Nếu hình chiếu gần nhất cách địa chỉ khách ít nhất 5 m, mỗi chặng xét thêm tối đa một hình chiếu ở mỗi phía cho từng đầu đón/trả. Các điểm bổ sung phải nằm trong bán kính tìm kiếm và cách hình chiếu gần nhất 60–350 m (mặc định) dọc tuyến, ưu tiên gần 150 m. Một tuyến đi qua cùng khu vực nhiều lần có thể sinh nhiều ứng viên. Chuyến theo điểm dừng dùng các mốc được phép đón/trả đã lưu. Với chuyến mới có điểm dừng, khách có thể lên tại điểm xuất phát, xuống tại điểm cuối và lên hoặc xuống ở điểm trung gian.
3. **Kiểm tra thứ tự và giờ.** P đứng trước Q theo thứ tự chặng và tỷ lệ vị trí trên chặng. Tìm kiếm dọc tuyến còn kiểm tra hướng di chuyển. Giờ tại vị trí tỷ lệ f bằng giờ rời đầu chặng cộng f nhân thời gian chạy chặng. Tại điểm dừng, dùng giờ rời để đón và giờ đến để trả. Thời gian chờ đã nằm trong lịch. Giờ đón phải còn ở tương lai và trong cửa sổ tìm kiếm theo ngày Việt Nam, kể cả khi xe có giờ xuất phát từ hôm trước.
4. **Kiểm tra ghế.** Tính số ghế khả dụng thấp nhất trên các đoạn con từ P tới Q, xét khách đã xác nhận và quyền ưu tiên định kỳ. Yêu cầu chờ duyệt không giữ ghế. Loại cặp thiếu ghế và tiếp tục xét cặp khác.
5. **Chọn cặp.** SQL ưu tiên tổng khoảng cách địa lý hai đầu nhỏ hơn, sau đó xét giờ đón và vị trí tuyến. Backend xếp lại các cặp đủ ghế đã giữ bằng tổng quãng đường tiếp cận theo chiều đi.

**Điểm số cần tối thiểu hóa**

`D(P,Q) = dGoong(A,P) + dGoong(Q,B)`

Goong dùng chế độ xe máy để ước lượng đường tiếp cận. Thời gian đi bộ tham khảo tính theo 75 m/phút. Đầu cách dưới 5 m được tính bằng 0. Nếu thiếu đường cho một đầu cần đo, cặp nhận điểm vô cực. Nếu tất cả đều thiếu hoặc đồng điểm, giữ thứ tự SQL. Khoảng cách đường thẳng cần được ghi rõ khi hiển thị thay thế.

| Cặp minh họa đủ ghế | A → P | Q → B | Tổng |
|---|---:|---:|---:|
| P1, Q1 | 200 m | 900 m | 1.100 m |
| P2, Q2 | 450 m | 250 m | 700 m |

Hệ thống chọn P2, Q2. Khách đi thêm 250 m ở đầu đón nhưng tiết kiệm 650 m ở đầu trả, giảm tổng cộng 400 m. Đây là ví dụ tính toán giả định.

## 2. Xếp hạng giữa các chuyến

Backend chọn một cặp đủ ghế cho mỗi chuyến, xếp theo chế độ Phù hợp nhất rồi mới giới hạn số chuyến trả về. Mobile có thể sắp xếp lại tập kết quả này bằng hai chế độ khác. Ví dụ, nếu chỉ trả một chuyến và hai chuyến đều đạt ngưỡng phù hợp, chuyến lệch giờ đón 5 phút đứng trước chuyến lệch 30 phút dù khoảng cách đường thẳng xa hơn.

| Bộ lọc | Thứ tự ưu tiên |
|---|---|
| Phù hợp nhất | Cả hai đầu trong ngưỡng địa lý, sau đó độ lệch tuyệt đối của giờ đón, rồi tổng đường tiếp cận |
| Gần điểm đón | Đường đến P, sau đó độ lệch giờ đón |
| Giờ gần nhất | Độ lệch giờ đón |

Khi so tổng đường tiếp cận, chuyến có đủ dữ liệu hai đầu được ưu tiên hơn chuyến thiếu dữ liệu ở cùng mức phù hợp và độ lệch giờ. Nếu cùng thiếu, so tổng khoảng cách địa lý. Nếu vẫn hòa, ưu tiên giờ đón sớm hơn rồi mã chuyến. Khi chọn Gần điểm đón, chỉ xét độ tin cậy của đoạn đến điểm đón. Nhiều chuyến có thể cùng đạt nhãn Phù hợp nhất. Khi mở đặt chỗ, Mobile gửi mã chặng và tỷ lệ vị trí của cả hai điểm để Backend kiểm tra lại. Tìm thấy chuyến chưa đảm bảo giữ được ghế.

## 3. Giới hạn và cách diễn giải

- Mặc định trong mã nguồn là bán kính 5 km mỗi đầu, cửa sổ ±60 phút và ngưỡng phù hợp 2 km mỗi đầu. Cấu hình vận hành có thể khác. Bán kính áp dụng cho khoảng cách địa lý.
- Một truy vấn tìm kiếm lấy tối đa 1.000 cặp, ưu tiên một cặp mỗi chuyến trước các cặp tiếp theo. Sau khi kiểm tra ghế, giữ tối đa 21 cặp mỗi chuyến. Mỗi vòng đo Goong xét một cặp mỗi chuyến, ưu tiên nhóm phù hợp rồi gần giờ đón. Nếu ngân sách hết trong vòng đầu, một số chuyến có thể chỉ có khoảng cách đường thẳng. Mỗi phiên xét tối đa 48 truy vấn chưa có trong cache, tối đa 6 yêu cầu đồng thời và ngân sách 3,5 giây.
- Backend gộp yêu cầu đang chạy trùng tọa độ và cùng chiều. Mỗi tiến trình lưu tối đa 256 kết quả định tuyến thành công trong 5 phút. Nếu cả hai đoạn tiếp cận còn trong cache, bước xem trước dùng lại cả hai mà không gọi thêm Goong cho các đoạn này. Đổi điểm hoặc đảo chiều có thể cần truy vấn mới. Lần tìm đầu có thể tốn thêm lượt gọi do xét nhiều ứng viên. Khi đặt, hệ thống kiểm tra lại vị trí, giờ và sức chứa theo dữ liệu hiện hành.
- Kết quả tối ưu trong tập ứng viên đã xét. Không bảo đảm tìm được đường đi bộ ngắn nhất toàn tuyến, khả năng đến kịp hay vị trí dừng xe hợp pháp. Thời gian đi bộ ước lượng không tự động loại chuyến.

## Mã nguồn đối chiếu

- Backend — [Lọc không gian và giờ](../src/modules/trips/services/search/trip-route-candidates.service.ts), [ghế và giới hạn](../src/modules/trips/services/search/trip-search.service.ts), [xếp cặp](../src/modules/trips/services/search/walking-pairs.ts), [Goong](../src/modules/maps/services/walking.service.ts).
- Mobile — [Sắp xếp kết quả](../../Frontend-mobile/src/lib/trip-result-sort.ts), [truyền điểm hẹn](../../Frontend-mobile/src/hooks/use-trip-results.ts).

## Cấu hình

Trong Admin Web, nhóm **Tìm chuyến** có bốn giá trị lưu ở `system_settings`. Mặc định, bán kính tìm là 5 km, khoảng giờ đón là ±60 phút, ngưỡng gắn nhãn phù hợp là 2 km ở cả hai đầu và mỗi lần tìm trả tối đa 100 chuyến. Nhãn phù hợp không loại chuyến. Khách có thể chỉ định bán kính và khoảng giờ trong giới hạn cho phép.

Các ngưỡng lấy mẫu, góc lệch, giới hạn quét, tốc độ ước tính, ngân sách Goong và cache nằm trong [cấu hình Backend](../src/core/route-matching.config.ts). Xem [danh mục cấu hình](./system-settings-catalog.md#route-matching).
