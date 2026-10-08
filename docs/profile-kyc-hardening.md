# Khắc phục hồ sơ và KYC sau PR #13

- Mutation hồ sơ chỉ cập nhật tên, avatar, bio, ngày sinh và giới tính. Bỏ qua trường để giữ nguyên; null chỉ xóa trường nullable. Ngày sinh là YYYY-MM-DD hợp lệ, không ở tương lai theo giờ Việt Nam.
- Media mới lưu canonical blob key. URL Azure cũ đúng account/container được chuẩn hóa khi đọc và ký lại trong 15 phút; không tự di chuyển toàn bộ dữ liệu trong database. URL sai chủ sở hữu, sai purpose hoặc storage khác bị chặn, cần người dùng tải lại ảnh.
- Avatar Google từ luồng OAuth vẫn được hiển thị; API cập nhật avatar chỉ nhận ảnh do tài khoản tải lên với purpose AVATAR.
- Giấy tờ và số giấy tờ chỉ cho chủ hồ sơ hoặc ADMIN đã xác thực. Các relation owner được lấy cùng truy vấn hoặc truyền từ entity cha, không truy vấn riêng cho từng trường ảnh.
- Client nhận URL ngắn hạn. Lấy lại query hồ sơ/xe khi quay lại màn hình hoặc URL hết hạn; không dùng URL trong cache làm URL vĩnh viễn. Chưa có timer tự refresh ảnh đang mở liên tục trên màn hình quá 15 phút.
- Input luggageAllowed có thể bỏ qua: xe máy mặc định SMALL, ô tô MEDIUM. Xe máy chỉ nhận SMALL hoặc NO_LUGGAGE. Mobile giới hạn lựa chọn theo xe.

## Vận hành

Script reset chỉ chạy khi NODE_ENV=development hoặc test, nhận --email, mặc định preview. Thêm --apply để ghi dữ liệu trong transaction. Tài khoản có trip/violation history bị từ chối, không xóa lịch sử chế tài. Không chạy trên Azure production.

Không có schema database mới nên không cần migration DDL. Các SAS 5 năm đã phát hành vẫn có thể truy cập trực tiếp Azure cho đến khi bị thu hồi. Trước khi triển khai production cần xác định key đã dùng để ký và lập kế hoạch rotate Azure account key tương ứng (đồng bộ connection string của các ứng dụng liên quan); không rotate tự động trong PR. Chính sách SAS expiration chỉ giới hạn token mới, không thay thế việc thu hồi token cũ. Không ghi SAS/document photos vào terminal review KYC.

## Kiểm chứng

Unit test và GraphQL input coercion dùng repository mock, SDK Azure ký token bằng key giả; không kết nối Azure hay xóa dữ liệu thật. Cần smoke test staging: tải ảnh, cập nhật hồ sơ, nộp giấy tờ, admin xem/duyệt, truy cập trái quyền bị chặn, tạo chuyến xe máy và ô tô. Reset cần kiểm thử rollback trên PostgreSQL local/test trước sử dụng trên dữ liệu dev quan trọng.
