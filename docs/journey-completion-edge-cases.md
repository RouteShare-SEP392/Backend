# Kết thúc hành trình, chốt tiền và thu tiền — các tình huống đã chốt

Mốc đối chiếu: **27/11/2026**, Backend `191a3de`.

Tra [bản đồ tính năng](feature-and-diagram-guide.md) để biết phạm vi xác minh và nguồn luồng. Engine ở mốc main này còn cơ chế coverage cho nghĩa vụ xuống sớm. Quy tắc sửa đổi đã duyệt áp dụng cho chuyến công bố sau release tương ứng; cần đối chiếu rollout trước khi mô tả kết quả trên app. Hai phiên bản đều giữ tiền đã chốt bất biến.

## 1. Luồng chính

1. Tài xế xác nhận **“Trả khách”** khi khách thực sự xuống xe.
2. Hệ thống ghi nhận khách đã xuống, chốt tiền booking ngay và ngắt quyền xem vị trí xe của khách.
3. Khách nhận thông báo và thấy **“Cần trả”** cùng số tiền đã chốt.
4. Khách thanh toán trực tiếp cho tài xế tại thời điểm xuống xe.
5. Khi nhận đủ tiền, tài xế bấm **“Đã thanh toán”**. Phía tài xế hiển thị **“Đã thu”**, phía khách hiển thị **“Đã thanh toán”**.

Khách không cần bấm nút xác nhận thanh toán trên app. Chưa tích hợp MoMo/VNPay nên app chưa tự xác minh giao dịch. Việc ghi nhận khách xuống xe, số tiền phải trả và việc tài xế thực nhận tiền là ba dữ liệu riêng.

## 2. Đón khách và chia tiền

| ID | Tình huống | Cách xử lý đã chốt |
|---|---|---|
| SHARE-01 | Khách được duyệt nhưng chưa lên xe | Chưa tham gia chia tiền thực tế. Không tính như đã có mặt chỉ vì booking được xác nhận. |
| SHARE-02 | Tài xế xác nhận đón khách bằng mã hợp lệ | Bắt đầu chia tiền từ vị trí đón thực tế về sau. Không chia lại phần đường trước lúc khách lên. |
| SHARE-03 | Booking đặt nhiều ghế | Đón/trả cả booking; dùng số ghế đã đặt để chia tiền, không nhập lại số người lúc đón/trả. |
| SHARE-04 | Một khách đã xuống, người khác vẫn trên xe | Giữ lịch sử khách đã đi để tính đúng phần đường cùng đi. Không loại khách đã xuống khỏi toàn bộ lịch sử chia tiền. |
| SHARE-05 | Có đoạn xe không chở khách | Không phát sinh khoản thu khách cho đoạn trống. Tài xế không nằm trong mẫu số chia tiền khách. |
| SHARE-06 | Khách khác lên sau khi một booking đã chốt tiền | Chỉ ảnh hưởng phần đường tiếp theo chưa chốt của người liên quan. Không sửa tiền booking đã chốt hoặc hoàn tiền chỉ vì có người lên sau. |

## 3. Trả khách và chốt tiền

| ID | Tình huống | Cách xử lý đã chốt |
|---|---|---|
| DROP-01 | Khách xuống đúng điểm đã đặt | Tài xế xác nhận trả khách; ghi nhận đã xuống và chốt tiền ngay. Không đợi kết thúc toàn chuyến mới tính. |
| DROP-02 | Khách đã xuống nhưng chưa nhận đủ tiền | Booking đã trả khách, khoản thu vẫn **“Chưa thu”**. Không giữ trạng thái đang trên xe để thể hiện nợ tiền. |
| DROP-03 | Khách hỏi phải trả bao nhiêu | Thông báo và màn chi tiết hiển thị số tiền cuối cùng đã chốt, thống nhất giữa hai nơi. |
| DROP-04 | Khách đã được trả nhưng chuyến còn chạy | Thu hồi quyền theo dõi xe ngay; không chờ tài xế kết thúc chuyến hoặc xác nhận thu tiền. |
| DROP-05 | Tiền phải trả bằng 0 | Hiển thị **“Không cần thanh toán”**. Vẫn xác nhận trả khách thực tế; không tạo giao dịch thu tiền giả. |

## 4. Khách tự nguyện xuống sớm

Đây là ngoại lệ đã thống nhất: khách được xuống sớm nhưng giữ nghĩa vụ tài chính cho phần tuyến đã đặt còn lại. Mục đích là tránh việc giữ ghế rồi xuống sớm làm mất cơ hội đặt chỗ của khách khác và chuyển toàn bộ chi phí sang người còn lại.

| ID | Tình huống | Cách xử lý đã chốt |
|---|---|---|
| EARLY-01 | Khách muốn xuống trước điểm đã đặt | Đưa ra điểm xuống, số tiền phải trả và nghĩa vụ phần đường còn lại để khách đồng ý rõ ràng; tài xế xác nhận khách thực sự xuống. |
| EARLY-02 | Chỉ tài xế muốn cho khách xuống sớm | Không coi là khách tự nguyện. Không thay sự đồng ý của khách bằng thao tác một phía của tài xế. |
| EARLY-03 | Booking có nhiều người nhưng chỉ một người muốn xuống | Luồng hiện tại xử lý toàn bộ booking; chưa có tách nhóm hoặc sửa số ghế giữa chuyến. |
| EARLY-04 | Điểm xuống hoặc dữ liệu chia tiền thay đổi sau khi khách đồng ý | Tạo lại số tiền/yêu cầu và lấy lại sự đồng ý. Không dùng chấp thuận cũ cho phương án đã đổi. |
| EARLY-05 | Có khách dự kiến đón sau nhưng chưa lên xe | Không tính người đó vào mẫu số để giảm nghĩa vụ khách xuống sớm. Dùng lịch sử thực tế và những người đã lên xe ở thời điểm chốt. |
| EARLY-06 | Xe vượt điểm yêu cầu khi chưa xác nhận | Khi progress đáng tin cậy xác nhận đã đi qua, đóng yêu cầu và mời khách chọn điểm phía trước. ALIGHT vẫn cần xác nhận. |
| EARLY-07 | Khách đổi ý hoặc chọn điểm khác | Rút yêu cầu đang chờ. Điểm trả gốc được giữ; muốn điểm khác thì gửi yêu cầu mới. |
| EARLY-08 | Khách khác lên sau | Engine ở mốc đối chiếu trừ coverage đã phân bổ; quy tắc sửa đổi tính phần chia bình thường của khách đi sau theo occupancy thực tế. |
| EARLY-09 | Khách trước đã thanh toán, khách sau lên xe | Giữ số tiền đã chốt. |
| EARLY-10 | Khách xuống nhưng còn nghĩa vụ trên đoạn sau | Occupancy thực tế kết thúc ở điểm xuống; giữ nghĩa vụ, tiền thu và sự kiện xuống xe riêng. |
| EARLY-11 | Mất mạng hoặc chưa thống nhất | Chỉ hoàn tất khi server xác thực thao tác và đồng ý còn hiệu lực. |

Ví dụ dùng **phần chia cơ sở**, chưa gồm phí, giảm giá hoặc làm tròn. X đi một mình, đặt 10 km với mức 10.000đ/km và xin xuống sau 4 km. X đồng ý giữ nghĩa vụ cho 6 km còn lại; phần chia cơ sở của X là 100.000đ. Y lên sau đó và đi 6 km. Theo coverage của mốc main đối chiếu, Y có thể có phần chia cơ sở 0đ nếu đã được bao phủ toàn bộ. Theo quy tắc sửa đổi, Y là người duy nhất onboard trong 6 km nên phần chia cơ sở của Y là 60.000đ; khoản đã chốt của X vẫn giữ nguyên. Kiểm tra chính sách của chuyến trước khi chọn ví dụ.

## 5. Thu tiền và kết thúc chuyến

| ID | Tình huống | Cách xử lý đã chốt |
|---|---|---|
| PAY-01 | Khách trả tiền mặt hoặc chuyển khoản trực tiếp | Tài xế xác nhận đã nhận đủ tiền. Với chuyển khoản, VietQR dùng snapshot tài khoản nhận, khoản đã chốt và nội dung theo booking. Tài xế đối chiếu giao dịch ngân hàng trước khi bấm xác nhận. |
| PAY-02 | Khách nói đã chuyển nhưng tài xế chưa kiểm tra được | Chưa tự đánh dấu đã thu dựa trên lời nói hoặc trạng thái hành trình. Chờ tài xế xác nhận thực nhận. |
| PAY-03 | Khách đã trả nhưng tài xế quên bấm | Vẫn giữ **“Chưa thu”** cho đến khi tài xế xác nhận; không tự kết luận khách có lỗi. |
| PAY-04 | Chuyến đã kết thúc nhưng còn khoản chưa thu | Vẫn cho kết thúc về mặt vận hành khi đủ điều kiện hành trình. Giữ nguyên khoản phải thu và số tiền đã chốt. |
| PAY-05 | Khách thanh toán sau khi chuyến kết thúc | Tài xế vào chi tiết/lịch sử để xác nhận. Chỉ cập nhật việc đã thu; không mở lại chuyến hoặc tính lại tiền. |
| PAY-06 | Có khoản chưa thu | Không tự gán vi phạm, phạt khách hoặc chặn tài xế đăng chuyến. Báo chưa thu không tự chứng minh lỗi của khách. |
| PAY-07 | Trả một phần tiền hoặc cần sửa khoản đã chốt | Chưa nằm trong phạm vi luồng này. Luồng xác nhận hiện tại là đã nhận đủ tiền; không tự coi trả một phần là đã thanh toán. |
| PAY-08 | Người khác thao tác xác nhận thu | Chỉ tài xế sở hữu chuyến được xác nhận; khách không có nút demo **“Đã thanh toán”**. |

Kết thúc chuyến không đồng nghĩa đã thu hết tiền. Ngược lại, đã thu tiền không thay thế xác nhận khách xuống xe.

## 6. Xe hỏng, phải dừng hành trình

| ID | Tình huống khi xác nhận xe hỏng | Cách xử lý đã chốt |
|---|---|---|
| BREAK-01 | Khách vẫn đang trên xe | Miễn toàn bộ tiền booking đó, kể cả phần đã đi; kết thúc do sự cố. |
| BREAK-02 | Khách chưa được đón | Không phải thanh toán. |
| BREAK-03 | Khách đã xuống trước sự cố và đã thanh toán | Giữ số tiền đã chốt và việc đã thu; không hoàn tiền tự động. |
| BREAK-04 | Khách đã xuống trước sự cố nhưng còn **“Chưa thu”** | Vẫn giữ khoản phải thu; không miễn chỉ vì chưa thu được tiền. Tài xế vẫn có thể xác nhận khi nhận tiền sau đó. |
| BREAK-05 | Khách tự nguyện xuống sớm trước sự cố | Đã chốt tiền theo luồng xuống sớm thì giữ nguyên nghĩa vụ đó, dù đã thu hay chưa thu. |
| BREAK-06 | Toàn chuyến kết thúc do xe hỏng | Thông báo cho các bên, dừng quyền theo dõi xe. Không tự quy lỗi tài xế hoặc tuyên bố đã hoàn tiền. |

**Phân biệt quan trọng:** miễn tiền vì khách còn trên xe lúc xe hỏng; không miễn một khoản đã chốt khi khách đã được trả trước đó chỉ vì khoản đó chưa thu.

## 7. Phí nền tảng và phần để sau

- Phí mặc định 10%, snapshot khi đăng chuyến. Cộng phí vào phần chia trước khi áp dụng ưu đãi; lịch sử tài xế tách phí và số đã thu.
- Booking 0 đồng không tạo receipt hoặc phí giả. Coverage phụ thuộc phiên bản quyết toán; xem mục xuống sớm.
- **Tạm hoãn luồng tài xế nộp phí nền tảng.** Chưa đưa nhắc nộp, hạn chế đăng chuyến vì nợ phí hoặc xử phạt vào phạm vi này.
- MoMo/VNPay mới là hướng tích hợp để có thể tự kiểm tra thanh toán sau này, chưa phải lựa chọn nhà cung cấp đã triển khai.
- Chưa có ví, giữ hộ tiền, hoàn tiền tự động, thanh toán một phần hoặc luồng xử lý tranh chấp tổng quát.

## 8. Nhãn ngắn trên app

| Mục đích | Nhãn |
|---|---|
| Tài xế xác nhận khách xuống | **Trả khách** |
| Khoản chưa nhận | **Chưa thu** |
| Thao tác xác nhận đã nhận đủ tiền | **Đã thanh toán** |
| Trạng thái tài xế sau xác nhận | **Đã thu** |
| Khách xem số tiền phải trả | **Cần trả** |
| Khách xem sau xác nhận thu | **Đã thanh toán** |
| Booking có số tiền bằng 0 | **Không cần thanh toán** |
| Khoản phí và phần tài xế nhận | **Phí nền tảng**, **Thu nhập** |

## 9. Checklist nghiệm thu nghiệp vụ

- [ ] Khách được duyệt nhưng chưa lên không làm giảm phần chia của người đang đi.
- [ ] Trả khách chốt tiền ngay, thông báo đúng số tiền và ngắt theo dõi xe.
- [ ] Booking đã chốt vẫn góp đúng lịch sử chia tiền của đoạn đã cùng đi.
- [ ] Xuống sớm cần sự đồng ý đúng điểm, tiền và nghĩa vụ; thay đổi phải đồng ý lại.
- [ ] Khách đi sau có thể trả 0; không thu trùng và không hoàn/tính lại tiền khách trước.
- [ ] Nghĩa vụ chưa thu vẫn bao phủ đúng đoạn cho người sau; nợ thuộc khách ban đầu.
- [ ] Kết thúc chuyến với **“Chưa thu”**, sau đó ghi nhận đã thu được mà không đổi giá.
- [ ] Xe hỏng miễn khách đang trên xe nhưng giữ nợ đã chốt của khách xuống trước.
- [ ] Booking 0 đồng không cần xác nhận thu; khách không có nút demo thanh toán.
- [ ] Khách hoặc tài xế khác không được xác nhận thu tiền thay chủ chuyến.

Đây là checklist cần đối chiếu khi nghiệm thu, không phải báo cáo các mục đã vượt qua. Chuyến đang chạy theo dữ liệu/chính sách cũ cần được giữ tương thích; tài liệu này không tự chuyển đổi dữ liệu cũ sang chính sách mới.
