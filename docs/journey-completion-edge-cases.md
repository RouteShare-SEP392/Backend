# Kết thúc hành trình, chốt tiền và thu tiền — các tình huống đã chốt

Cập nhật: **28/10/2026**.

Tài liệu tổng hợp quyết định nghiệp vụ đã thống nhất cho luồng sau active trip. Dùng để đối chiếu thiết kế, triển khai và nghiệm thu; không có nghĩa các chức năng đã được tích hợp vào main hoặc chạy trên ứng dụng hiện tại.

Nguồn đối chiếu: [master context](../ROUTESHARE_MASTER_CONTEXT.md), mục **Journey completion and direct collection**. Khi ghi chú cũ khác tài liệu này, áp dụng quyết định mới: **trả khách và chốt tiền trước, ghi nhận đã thu riêng**.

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
| EARLY-06 | Khách xuống sớm đã chốt nhưng chưa trả tiền | Nghĩa vụ vẫn thuộc booking đó. Phần nghĩa vụ còn lại vẫn bù chi phí cùng đoạn đường cho người đi sau; không thu trùng vì khoản trước chưa thu được. |
| EARLY-07 | Khách khác lên sau trên phần đường đã được nghĩa vụ trước bao phủ | Chỉ chia phần chi phí chưa được bao phủ; có thể phải trả **0 đồng**. Đây là kết quả được chấp nhận. |
| EARLY-08 | Nghĩa vụ trước chỉ bao phủ một phần đường hoặc một phần chi phí | Chỉ bù đúng phần trùng khớp. Phần chưa được bao phủ vẫn chia cho khách thực tế đang đi. |
| EARLY-09 | Khách trước đã thanh toán, khách sau lên xe | Không hoàn tiền khách trước, không tính lại tiền đã chốt chỉ vì có người lên sau. |
| EARLY-10 | Khách đã xuống nhưng còn nghĩa vụ phần đường sau | Không coi khách đó vẫn đang ngồi trên xe. Tách chỗ ngồi thực tế, nghĩa vụ tiền và tiền đã thu. |
| EARLY-11 | Mất mạng hoặc hai bên chưa thống nhất | Không âm thầm coi đã đồng ý/đã trả khách. Chỉ hoàn tất theo xác nhận hợp lệ của luồng. |

### Ví dụ: Y có thể đi miễn phí

Giả sử đơn giá tổng phần khách chia là **10.000đ/km**, không có giảm giá; X đặt A → C dài 10 km và là khách duy nhất lúc bắt đầu.

- X tự nguyện xuống ở B, cách A 4 km, đồng ý giữ nghĩa vụ A → C. Tiền X được chốt là **100.000đ**: 40.000đ phần đã đi và 60.000đ nghĩa vụ B → C.
- Sau khi X xuống, Y lên ở B và đi đến C. Chi phí cơ sở B → C đã được nghĩa vụ của X bao phủ toàn bộ nên Y trả **0đ**.
- X vẫn phải trả 100.000đ, kể cả lúc chốt còn **“Chưa thu”**. Tài xế thu khoản đó từ X; không chuyển 60.000đ sang Y.
- Nếu X đã thanh toán, không hoàn lại tiền cho X khi Y lên. Y trả 0 không phát sinh thêm phí nền tảng trên phần chi phí đã được bao phủ.

Ví dụ chỉ minh họa trường hợp một khách ban đầu; khi có nhiều người/ghế, chia theo từng đoạn và số người thực tế, không áp nguyên con số này cho mọi booking.

## 5. Thu tiền và kết thúc chuyến

| ID | Tình huống | Cách xử lý đã chốt |
|---|---|---|
| PAY-01 | Khách trả tiền mặt hoặc chuyển khoản trực tiếp | Trước mắt tài xế tự kiểm tra và xác nhận đã nhận đủ tiền. App chưa xác minh từ nhà cung cấp thanh toán. |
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

- Phí nền tảng mặc định 10%, lấy theo cấu hình và chụp mức phí khi đăng chuyến; khấu trừ từ phần tài xế nhận.
- Phần chi phí đã được nghĩa vụ trước bao phủ không bị thu cơ sở/phí lần hai. Booking 0 đồng không có khoản thu hoặc phí giả.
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
