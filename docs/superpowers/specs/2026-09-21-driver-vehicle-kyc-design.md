# Thiết Kế Chi Tiết: Phân Hệ Quản Lý Tài Xế, Phương Tiện & Xác Thực KYC (Driver, Vehicles & KYC Verification)

**Tài liệu thiết kế kiến trúc kỹ thuật (Technical Design Spec)**  
**Dự án:** RouteShare — Nền tảng chia sẻ chi phí hành trình (Cost-Sharing Carpooling)  
**Ngày:** 21/09/2026  
**Trạng thái:** Chờ phê duyệt (Pending Approval)

---

## 1. Mục tiêu & Bối cảnh (Objectives & Context)

### 1.1. Bối cảnh
Hệ thống RouteShare đã hoàn thiện phân hệ Authentication & User cơ bản (Đăng ký/Đăng nhập bằng SĐT & Mật khẩu, Google OAuth, Soft-gate xác thực SĐT qua SpeedSMS với Redis rate limit, atomic Lua script và CSPRNG). 

Để người dùng có thể đăng tải hành trình (`trips`), theo quy tắc cốt lõi bất biến (**Architectural Invariants** tại `ROUTESHARE_MASTER_CONTEXT.md`):
- RouteShare **KHÔNG** phải là ứng dụng gọi xe (Ride-hailing) như Grab/Xanh SM, mà là nền tảng chia sẻ chi phí cho chủ xe cá nhân có hành trình định kỳ/sẵn có.
- Hệ thống phân quyền chặt chẽ: Role hệ thống của người dùng strictly chỉ có `ADMIN` và `USER`. Quyền trở thành Tài xế (Driver eligibility) được tính toán động (derived) dựa trên trạng thái xác thực hồ sơ (`driver_profiles`) và phương tiện (`vehicles`).
- Tài xế chỉ được phép đăng chuyến khi:
  1. Đã được phê duyệt hồ sơ định danh cá nhân (CCCD) và bằng lái xe (GPLX).
  2. Đã đăng ký và được phê duyệt ít nhất 01 phương tiện hợp lệ (Cà-vẹt/Đăng ký xe).

### 1.2. Mục tiêu kỹ thuật
1. Xây dựng Data Model và TypeORM Entities cho: `driver_profiles`, `vehicles`, `driver_verifications`, `vehicle_verifications`.
2. Tạo TypeORM Migration đồng bộ vào cơ sở dữ liệu PostgreSQL (AWS RDS) với PostGIS sẵn sàng.
3. Xây dựng dịch vụ cấp `AWS S3 Presigned URL` (với chế độ Dev Mock Fallback) để client upload ảnh giấy tờ an toàn, trực tiếp lên S3 mà không gây nghẽn băng thông backend.
4. Triển khai GraphQL Code-First Schemas (Queries, Mutations, Resolvers) cho:
   - Người dùng đăng ký hồ sơ tài xế và upload tài liệu.
   - Người dùng đăng ký/quản lý danh sách xe cá nhân.
   - Admin phê duyệt/từ chối hồ sơ và phương tiện.
   - Cơ chế `AUTO_APPROVE_KYC` phục vụ phát triển & test nhanh trong môi trường DEV.
5. Triển khai Guard `@RequireApprovedDriver()` và GraphQL Field Resolvers để bảo vệ các mutation tạo chuyến đi sau này.
6. Phát domain events (`DriverVerificationApprovedEvent`, `DriverVerificationRejectedEvent`, `VehicleVerificationApprovedEvent`) qua EventEmitter nội bộ.
7. Viết unit test đạt chuẩn TDD cho toàn bộ business logic.

---

## 2. Kiến trúc & Mô hình Dữ liệu (Data Model & Architecture)

### 2.1. Sơ đồ Quan hệ Thực thể (ERD)

```mermaid
erDiagram
    users ||--o| driver_profiles : "1-1 (has driver profile)"
    driver_profiles ||--o{ driver_verifications : "1-N (CCCD, GPLX)"
    driver_profiles ||--o{ vehicles : "1-N (owns vehicles)"
    vehicles ||--o{ vehicle_verifications : "1-N (Registration documents)"
    users ||--o{ driver_verifications : "reviewed_by (Admin)"
    users ||--o{ vehicle_verifications : "reviewed_by (Admin)"
```

### 2.2. Chi tiết các Entities

#### 1. `DriverProfile` (Bảng `driver_profiles`)
- `id`: UUID (Primary Key)
- `userId`: UUID (Unique, Foreign Key -> `users.id`, onDelete: CASCADE)
- `bio`: `text` (Giới thiệu bản thân của tài xế, nullable)
- `experienceYears`: `integer` (Số năm kinh nghiệm lái xe, default: 0)
- `verificationStatus`: `enum` (`verification_status`: `NOT_SUBMITTED`, `PENDING`, `APPROVED`, `REJECTED`)
- `verifiedAt`: `timestamptz` (Thời điểm duyệt, nullable)
- `rejectionReason`: `text` (Lý do từ chối nếu bị reject, nullable)
- `createdAt`, `updatedAt`: `timestamptz`

#### 2. `DriverVerification` (Bảng `driver_verifications`)
- `id`: UUID (Primary Key)
- `driverId`: UUID (Foreign Key -> `driver_profiles.id`, onDelete: CASCADE)
- `verificationType`: `enum` (`driver_verification_type`: `IDENTITY_CARD`, `DRIVER_LICENSE`)
- `licenseClass`: `enum` (`license_class`: `A1`, `A2`, `A`, `B1`, `B2`, `B`, `C`, `D`, `E`, nullable khi là CCCD; bắt buộc khi là GPLX)
- `documentNumber`: `varchar(50)` (Số CCCD hoặc số GPLX)
- `frontImageUrl`: `varchar(500)` (URL ảnh mặt trước)
- `backImageUrl`: `varchar(500)` (URL ảnh mặt sau)
- `status`: `enum` (`verification_status`: `PENDING`, `APPROVED`, `REJECTED`)
- `rejectionReason`: `text` (nullable)
- `reviewedBy`: UUID (Foreign Key -> `users.id`, Admin, nullable)
- `reviewedAt`: `timestamptz` (nullable)
- `createdAt`, `updatedAt`: `timestamptz`

> **Quy tắc Bằng lái xe (GPLX Ô tô vs Xe máy):**
> 1. Tài xế có thể nộp **nhiều GPLX** (ví dụ nộp cả bằng A1 cho xe máy và bằng B2 cho ô tô).
> 2. **Đối chiếu tương thích Phương tiện**:
>    - Xe máy (`MOTORBIKE`): Yêu cầu có ít nhất 01 GPLX đã được `APPROVED` với `licenseClass in ['A1', 'A2', 'A']`.
>    - Ô tô (`CAR_4_SEATS`, `CAR_7_SEATS`): Yêu cầu có ít nhất 01 GPLX đã được `APPROVED` với `licenseClass in ['B1', 'B2', 'B', 'C', 'D', 'E']`.
> 3. **Kiểm tra 2 lớp bảo vệ (2-Layer Validation)**:
>    - **Lớp 1 (Duyệt xe)**: Khi Admin duyệt phương tiện, hệ thống kiểm tra tài xế đã nộp/được duyệt GPLX phù hợp với loại xe đó chưa.
>    - **Lớp 2 (Tạo chuyến đi)**: Khi tài xế tạo chuyến (`createTrip`), hệ thống bắt buộc đối chiếu chiếc xe được chọn với danh sách GPLX đã `APPROVED` của tài xế. Nếu tài xế chỉ có bằng xe máy mà chọn ô tô để tạo chuyến thì hệ thống sẽ từ chối ngay lập tức.

#### 3. `Vehicle` (Bảng `vehicles`)
- `id`: UUID (Primary Key)
- `driverId`: UUID (Foreign Key -> `driver_profiles.id`, onDelete: CASCADE)
- `make`: `varchar(100)` (Hãng xe: Toyota, Honda, Hyundai, VinFast, ...)
- `model`: `varchar(100)` (Dòng xe: Vios, City, Accent, VF8, ...)
- `year`: `integer` (Năm sản xuất)
- `color`: `varchar(50)` (Màu sắc)
- `licensePlate`: `varchar(20)` (Biển kiểm soát xe, Unique)
- `type`: `enum` (`vehicle_type`: `CAR_4_SEATS`, `CAR_7_SEATS`, `MOTORBIKE`)
- `seatCapacity`: `integer` (Số chỗ ngồi thực tế chở khách, e.g., xe 4 chỗ có 3 chỗ khách)
- `comfortFeatures`: `text[]` (Mảng tiện nghi: `['AIR_CONDITIONER', 'WIFI', 'CHARGER', 'NO_SMOKING']`)
- `verificationStatus`: `enum` (`verification_status`: `NOT_SUBMITTED`, `PENDING`, `APPROVED`, `REJECTED`)
- `verifiedAt`: `timestamptz` (nullable)
- `rejectionReason`: `text` (nullable)
- `isActive`: `boolean` (default: true)
- `createdAt`, `updatedAt`: `timestamptz`

#### 4. `VehicleVerification` (Bảng `vehicle_verifications`)
- `id`: UUID (Primary Key)
- `vehicleId`: UUID (Foreign Key -> `vehicles.id`, onDelete: CASCADE)
- `documentType`: `enum` (`vehicle_verification_type`: `VEHICLE_REGISTRATION`)
- `documentNumber`: `varchar(50)` (Số cà-vẹt / giấy đăng ký xe)
- `frontImageUrl`: `varchar(500)` (URL ảnh mặt trước)
- `backImageUrl`: `varchar(500)` (URL ảnh mặt sau)
- `status`: `enum` (`verification_status`: `PENDING`, `APPROVED`, `REJECTED`)
- `rejectionReason`: `text` (nullable)
- `reviewedBy`: UUID (Foreign Key -> `users.id`, Admin, nullable)
- `reviewedAt`: `timestamptz` (nullable)
- `createdAt`, `updatedAt`: `timestamptz`

---

## 3. Kiến trúc Lưu trữ Ảnh Giấy tờ (Storage & Presigned S3)

### 3.1. Dịch vụ `StorageService` (`src/core/storage/storage.service.ts`)
- **Nguyên lý Zero-Server-Memory**: Backend không nhận upload file nhị phân trực tiếp để tránh chiếm RAM và nghẽn Network I/O khi nhiều tài xế cùng gửi ảnh độ phân giải cao.
- **Quy trình hoạt động**:
  1. Client gửi request GraphQL Query `getPresignedUploadUrl(purpose: UploadPurpose, fileName: string, mimeType: string)`.
  2. Backend sinh URL upload S3 dạng pre-signed có thời hạn (15 phút) sử dụng `@aws-sdk/s3-request-presigner` và `@aws-sdk/client-s3`.
  3. Client trực tiếp upload file từ Mobile App lên AWS S3 (hoặc Cloudflare R2).
  4. Sau khi upload thành công, client gửi URL kết quả vào GraphQL Mutation nộp hồ sơ (`submitDriverVerification` hoặc `submitVehicleVerification`).
- **Chế độ Dev Mock Fallback**:
  - Nếu thiếu biến môi trường AWS S3 (`AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`), hệ thống tự động sinh mock upload URL an toàn để dev/tester kiểm thử cục bộ mà không gặp lỗi crash server.

---

## 4. GraphQL API Contracts

### 4.1. Driver Profile & Verifications (Dành cho Người Dùng)
- **Queries**:
  - `myDriverProfile`: Lấy thông tin hồ sơ tài xế và trạng thái xác thực của người dùng hiện tại (`@CurrentUser()`).
  - `myVehicles`: Lấy danh sách phương tiện đã đăng ký của người dùng hiện tại.
  - `getPresignedUploadUrl(input: PresignedUrlInput)`: Lấy URL để upload ảnh giấy tờ.
- **Mutations**:
  - `registerDriverProfile(input: RegisterDriverProfileInput)`: Tạo hồ sơ tài xế ban đầu (`bio`, `experienceYears`).
  - `submitDriverVerification(input: SubmitDriverVerificationInput)`: Nộp ảnh & số giấy tờ CCCD/GPLX (chuyển trạng thái sang `PENDING`).
  - `createVehicle(input: CreateVehicleInput)`: Thêm phương tiện mới.
  - `submitVehicleVerification(input: SubmitVehicleVerificationInput)`: Nộp giấy tờ cà-vẹt xe (chuyển trạng thái sang `PENDING`).
  - `toggleVehicleActive(vehicleId: ID)`: Bật/tắt trạng thái hoạt động của phương tiện.

### 4.2. Admin Management (Dành cho Quản trị viên `@Roles(UserRole.ADMIN)`)
- **Queries**:
  - `adminPendingDriverVerifications`: Danh sách hồ sơ tài xế đang chờ duyệt.
  - `adminPendingVehicleVerifications`: Danh sách phương tiện đang chờ duyệt.
- **Mutations**:
  - `adminReviewDriverVerification(input: AdminReviewVerificationInput)`: Duyệt (`APPROVED`) hoặc Từ chối (`REJECTED` kèm `rejectionReason`). Khi cả CCCD và GPLX đều được duyệt, `driver_profiles.verificationStatus` tự động chuyển sang `APPROVED`.
  - `adminReviewVehicleVerification(input: AdminReviewVerificationInput)`: Duyệt hoặc Từ chối phương tiện.
- **Cơ chế `AUTO_APPROVE_KYC`**:
  - Trong file `.env`, nếu `AUTO_APPROVE_KYC=true` (chỉ áp dụng khi `NODE_ENV !== 'production'`), ngay khi người dùng gọi `submitDriverVerification` hoặc `submitVehicleVerification`, service sẽ tự động cập nhật trạng thái sang `APPROVED` để hỗ trợ quá trình test luồng đăng chuyến tức thì.

---

## 5. Phân quyền & Driver Eligibility Guard

### 5.1. Guard `@RequireApprovedDriver()`
- Áp dụng trên các Resolver/Mutation yêu cầu tư cách tài xế (ví dụ `createTrip`, `cancelTripByDriver`).
- **Logic kiểm tra**:
  1. Lấy `user` từ `@CurrentUser()`.
  2. Truy vấn `driver_profiles` theo `userId`. Nếu chưa có hoặc `verificationStatus !== 'APPROVED'`, quăng lỗi `ForbiddenException('Bạn chưa hoàn tất xác thực hồ sơ tài xế để thực hiện hành động này.')`.
  3. Kiểm tra xem tài xế có ít nhất một phương tiện đang hoạt động (`isActive = true`) và đã được duyệt (`verificationStatus === 'APPROVED'`). Nếu không có, quăng lỗi `ForbiddenException('Bạn cần ít nhất một phương tiện đã được duyệt để đăng chuyến.')`.

---

## 6. Xử lý Lỗi & Ngôn ngữ (Vietnamese Invariant)

Toàn bộ thông báo lỗi và phản hồi trả về client 100% bằng tiếng Việt thân thiện, rõ ràng:
- *"Hồ sơ tài xế của bạn đang trong quá trình xét duyệt."*
- *"Phương tiện này đã được đăng ký trên hệ thống với biển số xe đã tồn tại."*
- *"Ảnh mặt trước và mặt sau của giấy tờ là bắt buộc."*
- *"Bạn cần tải lên giấy tờ hợp lệ (định dạng JPG, PNG, WEBP tối đa 5MB)."*

---

## 7. Kế hoạch Kiểm thử & Đảm bảo Chất lượng (TDD)

1. **Unit Tests (`src/modules/drivers/drivers.service.spec.ts`)**:
   - Kiểm tra tạo hồ sơ tài xế thành công.
   - Kiểm tra nộp xác thực CCCD & GPLX (trạng thái chuyển sang `PENDING` hoặc auto-approve nếu bật cờ).
   - Kiểm tra Admin duyệt tài xế: chuyển sang `APPROVED`, phát domain event.
   - Kiểm tra Admin từ chối: yêu cầu có lý do từ chối rõ ràng.
2. **Unit Tests (`src/modules/vehicles/vehicles.service.spec.ts`)**:
   - Kiểm tra đăng ký xe với biển số duy nhất.
   - Kiểm tra biển số trùng lặp báo lỗi `ConflictException`.
   - Kiểm tra duyệt xe và kích hoạt xe.
3. **Guard Tests (`src/common/guards/require-approved-driver.guard.spec.ts`)**:
   - Chặn người dùng chưa KYC tài xế.
   - Chặn người dùng đã KYC tài xế nhưng chưa có xe được duyệt.
   - Cho phép người dùng đủ điều kiện đi tiếp.
