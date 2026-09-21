# Driver, Vehicles & KYC Verification Implementation Plan

> **For agentic workers:** REQUIRED EXECUTION INVARIANT: As specified in `AGENTS.md` Rule 8, use **Inline Execution** (zero subagent overhead) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Triển khai hoàn thiện phân hệ Quản lý Tài xế, Phương tiện và Xác thực KYC (CCCD, GPLX ô tô/xe máy, Đăng ký xe cà-vẹt) cùng Guard kiểm tra quyền tài xế động `@RequireApprovedDriver()` trên NestJS + GraphQL + TypeORM.

**Architecture:** Modular Monolith theo kiến trúc NestJS + TypeORM + GraphQL Code-First. Quản lý hồ sơ tài xế và phương tiện với trạng thái xác thực riêng biệt (`PENDING`, `APPROVED`, `REJECTED`), hỗ trợ upload ảnh S3 qua Presigned URL (kèm Dev mock fallback), cơ chế đối soát tương thích 2 lớp giữa Hạng GPLX (`licenseClass`) và Loại xe (`vehicleType`), và phát domain events khi xét duyệt KYC.

**Tech Stack:** NestJS, TypeScript, TypeORM, PostgreSQL (RDS), GraphQL (Apollo Code-First), `@nestjs/event-emitter`, `@nestjs/jwt`, `@nestjs/config`.

**Spec:** [`docs/superpowers/specs/2026-09-21-driver-vehicle-kyc-design.md`](file:///d:/Users/ADMIN/Desktop/RouteShareProject/docs/superpowers/specs/2026-09-21-driver-vehicle-kyc-design.md)

## Global Constraints

- **System Roles Invariant**: Role hệ thống chỉ gồm `ADMIN` và `USER`. Quyền lái xe là dynamic derived từ `driver_profiles` và `vehicles`.
- **Zero-Server-Memory Upload**: Ảnh giấy tờ upload trực tiếp từ client lên S3 qua Presigned URL; backend chỉ lưu trữ URL và đối soát.
- **Vietnamese Error Messages**: 100% thông báo lỗi trả về cho client bằng tiếng Việt.
- **2-Layer License Compatibility**: Xe máy yêu cầu GPLX hạng A1/A2/A; Ô tô yêu cầu GPLX hạng B1/B2/B/C/D/E. Bắt buộc kiểm tra khi Duyệt xe và khi Tạo chuyến.
- **TDD & Inline Execution**: Viết unit test cho từng service/guard, chạy test xác nhận trước khi hoàn thành task.

---

### Task 1: Enums & TypeORM Entities cho Driver, Vehicles & Verifications

**Files:**
- Create: `src/common/enums/verification-status.enum.ts`
- Create: `src/modules/drivers/enums/driver-verification-type.enum.ts`
- Create: `src/modules/drivers/enums/license-class.enum.ts`
- Create: `src/modules/vehicles/enums/vehicle-type.enum.ts`
- Create: `src/modules/vehicles/enums/vehicle-verification-type.enum.ts`
- Create: `src/modules/drivers/entities/driver-profile.entity.ts`
- Create: `src/modules/drivers/entities/driver-verification.entity.ts`
- Create: `src/modules/vehicles/entities/vehicle.entity.ts`
- Create: `src/modules/vehicles/entities/vehicle-verification.entity.ts`
- Test: `src/modules/drivers/entities/driver-profile.entity.spec.ts`

**Interfaces:**
- Produces:
  - `VerificationStatus`: `NOT_SUBMITTED`, `PENDING`, `APPROVED`, `REJECTED`
  - `DriverVerificationType`: `IDENTITY_CARD`, `DRIVER_LICENSE`
  - `LicenseClass`: `A1`, `A2`, `A`, `B1`, `B2`, `B`, `C`, `D`, `E`
  - `VehicleType`: `CAR_4_SEATS`, `CAR_7_SEATS`, `MOTORBIKE`
  - `VehicleVerificationType`: `VEHICLE_REGISTRATION`
  - `DriverProfile` entity (hasOne `User`, hasMany `DriverVerification`, hasMany `Vehicle`)
  - `DriverVerification` entity (belongsTo `DriverProfile`, belongsTo `User` as reviewer)
  - `Vehicle` entity (belongsTo `DriverProfile`, hasMany `VehicleVerification`)
  - `VehicleVerification` entity (belongsTo `Vehicle`, belongsTo `User` as reviewer)

- [ ] **Step 1: Create Enums**
  Tạo các enums và đăng ký với GraphQL via `registerEnumType`.

- [ ] **Step 2: Write Entity Classes**
  Khai báo các TypeORM Entity và GraphQL `@ObjectType()` tương ứng với các cột, quan hệ `OneToOne`, `OneToMany`, `ManyToOne`.

- [ ] **Step 3: Write Entity Unit Test**
  Viết unit test xác nhận việc khởi tạo entity, kiểm tra default status là `NOT_SUBMITTED` hoặc `PENDING`.

- [ ] **Step 4: Run test to verify**
  Chạy: `npx jest src/modules/drivers/entities/driver-profile.entity.spec.ts`
  Kết quả mong đợi: PASS.

- [ ] **Step 5: Commit**
  `git add src/common/enums/ src/modules/drivers/ src/modules/vehicles/`
  `git commit -m "feat(domain): add entities and enums for driver, vehicles and verifications"`

---

### Task 2: TypeORM Database Migration & Data Source Sync

**Files:**
- Create: `src/core/database/migrations/1726900000000-CreateDriverAndVehicleTables.ts`
- Modify: `src/core/database/data-source.ts`
- Modify: `src/core/database/database.module.ts`

**Interfaces:**
- Consumes: Entities from Task 1
- Produces: PostgreSQL tables: `driver_profiles`, `driver_verifications`, `vehicles`, `vehicle_verifications` with foreign keys and indexes.

- [ ] **Step 1: Register entities in data-source.ts & database.module.ts**
  Import `DriverProfile`, `DriverVerification`, `Vehicle`, `VehicleVerification` vào mảng entities.

- [ ] **Step 2: Write migration class**
  Viết migration tạo enums và tables tương ứng trong cơ sở dữ liệu PostgreSQL.

- [ ] **Step 3: Verify build**
  Chạy: `npm run build`
  Kết quả mong đợi: Compile thành công.

- [ ] **Step 4: Commit**
  `git add src/core/database/`
  `git commit -m "feat(database): add migration for driver and vehicle tables"`

---

### Task 3: StorageService với Presigned S3 URL & Dev Mock Fallback

**Files:**
- Create: `src/core/storage/storage.service.ts`
- Create: `src/core/storage/storage.service.spec.ts`
- Create: `src/core/storage/storage.module.ts`
- Create: `src/core/storage/dto/presigned-url.input.ts`
- Create: `src/core/storage/dto/presigned-url.response.ts`

**Interfaces:**
- Produces: `StorageService.getPresignedUploadUrl(userId: string, purpose: string, fileName: string, mimeType: string): Promise<PresignedUrlResponse>`

- [ ] **Step 1: Write failing test for StorageService**
  Test các trường hợp:
  - Trả về presigned PUT URL với key định dạng: `uploads/{userId}/{purpose}/{uuid}-{fileName}`
  - Trong môi trường DEV nếu thiếu AWS S3 env vars: trả về mock dev upload URL an toàn kèm thông báo hướng dẫn.
  - Từ chối mimeType không hợp lệ (chỉ cho phép `image/jpeg`, `image/png`, `image/webp`).

- [ ] **Step 2: Run test to verify it fails**
  Chạy: `npx jest src/core/storage/storage.service.spec.ts`
  Kết quả mong đợi: FAIL.

- [ ] **Step 3: Implement minimal StorageService**
  Cài đặt logic sinh S3 Presigned URL (dùng `@aws-sdk/s3-request-presigner` hoặc dev fallback mock URL).

- [ ] **Step 4: Run test to verify it passes**
  Chạy: `npx jest src/core/storage/storage.service.spec.ts`
  Kết quả mong đợi: PASS.

- [ ] **Step 5: Commit**
  `git add src/core/storage/`
  `git commit -m "feat(core): add storage service for S3 presigned upload URLs with dev fallback"`

---

### Task 4: Domain Events cho Phê Duyệt & Từ Chối KYC

**Files:**
- Create: `src/modules/drivers/events/driver-verification-approved.event.ts`
- Create: `src/modules/drivers/events/driver-verification-rejected.event.ts`
- Create: `src/modules/vehicles/events/vehicle-verification-approved.event.ts`
- Create: `src/modules/vehicles/events/vehicle-verification-rejected.event.ts`
- Test: `src/modules/drivers/events/driver-events.spec.ts`

**Interfaces:**
- Consumes: `DomainEvent` base class từ `src/core/events/domain-event.base.ts`
- Produces:
  - `DriverVerificationApprovedEvent(driverId, userId, verificationType, licenseClass)`
  - `DriverVerificationRejectedEvent(driverId, userId, reason)`
  - `VehicleVerificationApprovedEvent(vehicleId, driverId, vehicleType, plateNumber)`
  - `VehicleVerificationRejectedEvent(vehicleId, driverId, reason)`

- [ ] **Step 1: Implement Event Classes**
  Kế thừa `DomainEvent`, cung cấp `eventName`, payload và metadata.

- [ ] **Step 2: Write unit test for events**
  Xác nhận event auto-generate UUID `eventId`, `occurredAt`, payload truyền vào.

- [ ] **Step 3: Run test**
  Chạy: `npx jest src/modules/drivers/events/driver-events.spec.ts`
  Kết quả mong đợi: PASS.

- [ ] **Step 4: Commit**
  `git add src/modules/drivers/events/ src/modules/vehicles/events/`
  `git commit -m "feat(events): add domain events for driver and vehicle KYC status transitions"`

---

### Task 5: Drivers Module (Service, Resolvers, DTOs & TDD)

**Files:**
- Create: `src/modules/drivers/dto/register-driver-profile.input.ts`
- Create: `src/modules/drivers/dto/submit-driver-verification.input.ts`
- Create: `src/modules/drivers/dto/admin-review-driver-verification.input.ts`
- Create: `src/modules/drivers/dto/driver-profile.type.ts`
- Create: `src/modules/drivers/dto/driver-verification.type.ts`
- Create: `src/modules/drivers/drivers.service.ts`
- Create: `src/modules/drivers/drivers.service.spec.ts`
- Create: `src/modules/drivers/drivers.resolver.ts`
- Create: `src/modules/drivers/drivers.module.ts`

**Interfaces:**
- Produces:
  - `DriversService.getOrCreateProfile(userId)`
  - `DriversService.submitVerification(userId, input)`
  - `DriversService.adminReviewVerification(adminId, input)`
  - `DriversResolver`: Queries `myDriverProfile`, `adminPendingDriverVerifications`; Mutations `registerDriverProfile`, `submitDriverVerification`, `adminReviewDriverVerification`.

- [ ] **Step 1: Write unit test for DriversService**
  Test các nghiệp vụ:
  - Đăng ký hồ sơ tài xế (`bio`, `experienceYears`).
  - Nộp giấy tờ CCCD / GPLX (`licenseClass` bắt buộc khi nộp GPLX, không được để trống).
  - Admin duyệt hồ sơ: Nếu có cả CCCD và GPLX `APPROVED`, tự động đổi trạng thái `driver_profiles.verificationStatus` sang `APPROVED` và emit event.
  - Admin từ chối: yêu cầu bắt buộc có `rejectionReason`.
  - Hỗ trợ cờ `AUTO_APPROVE_KYC=true` khi chạy dev: tự động duyệt sau khi submit.

- [ ] **Step 2: Run test to verify it fails**
  Chạy: `npx jest src/modules/drivers/drivers.service.spec.ts`
  Kết quả: FAIL.

- [ ] **Step 3: Implement DriversService & DriversResolver**
  Viết code service và resolver, bảo vệ mutations người dùng bằng `@UseGuards(JwtAuthGuard)` và Admin bằng `@Roles(UserRole.ADMIN)`.

- [ ] **Step 4: Run test to verify it passes**
  Chạy: `npx jest src/modules/drivers/drivers.service.spec.ts`
  Kết quả mong đợi: PASS.

- [ ] **Step 5: Commit**
  `git add src/modules/drivers/`
  `git commit -m "feat(drivers): implement driver profile, verification service and GraphQL resolvers"`

---

### Task 6: Vehicles Module (Service, License Compatibility & TDD)

**Files:**
- Create: `src/modules/vehicles/dto/create-vehicle.input.ts`
- Create: `src/modules/vehicles/dto/submit-vehicle-verification.input.ts`
- Create: `src/modules/vehicles/dto/admin-review-vehicle-verification.input.ts`
- Create: `src/modules/vehicles/dto/vehicle.type.ts`
- Create: `src/modules/vehicles/dto/vehicle-verification.type.ts`
- Create: `src/modules/vehicles/vehicles.service.ts`
- Create: `src/modules/vehicles/vehicles.service.spec.ts`
- Create: `src/modules/vehicles/vehicles.resolver.ts`
- Create: `src/modules/vehicles/vehicles.module.ts`

**Interfaces:**
- Produces:
  - `VehiclesService.createVehicle(userId, input)`
  - `VehiclesService.submitVerification(userId, input)`
  - `VehiclesService.adminReviewVerification(adminId, input)`
  - `VehiclesService.validateVehicleDriverCompatibility(driverId, vehicleId)`: Kiểm tra xe và hạng GPLX tương thích.
  - `VehiclesResolver`: Queries `myVehicles`, `adminPendingVehicleVerifications`; Mutations `createVehicle`, `submitVehicleVerification`, `adminReviewVehicleVerification`, `toggleVehicleActive`.

- [ ] **Step 1: Write unit test for VehiclesService & License Compatibility**
  Test các nghiệp vụ:
  - Thêm xe: kiểm tra biển số trùng lặp (`ConflictException`).
  - Đối soát GPLX khi Duyệt xe:
    - Nếu xe là `MOTORBIKE` mà tài xế chưa có bằng `A1`/`A2`/`A` -> báo lỗi không duyệt.
    - Nếu xe là `CAR_4_SEATS` mà tài xế chỉ có bằng `A1` -> báo lỗi không duyệt.
    - Nếu xe là `CAR_4_SEATS` và tài xế có bằng `B2` -> duyệt thành công.
  - Nộp đăng ký xe cà-vẹt: chuyển trạng thái sang `PENDING`.
  - Hỗ trợ cờ `AUTO_APPROVE_KYC=true` khi chạy dev.

- [ ] **Step 2: Run test to verify it fails**
  Chạy: `npx jest src/modules/vehicles/vehicles.service.spec.ts`
  Kết quả: FAIL.

- [ ] **Step 3: Implement VehiclesService & VehiclesResolver**
  Cài đặt đầy đủ logic đối soát, validation và resolvers.

- [ ] **Step 4: Run test to verify it passes**
  Chạy: `npx jest src/modules/vehicles/vehicles.service.spec.ts`
  Kết quả: PASS.

- [ ] **Step 5: Commit**
  `git add src/modules/vehicles/`
  `git commit -m "feat(vehicles): implement vehicles management, verification and license compatibility validation"`

---

### Task 7: Driver Eligibility Guard & Resolver Integration

**Files:**
- Create: `src/common/guards/require-approved-driver.guard.ts`
- Create: `src/common/guards/require-approved-driver.guard.spec.ts`
- Modify: `src/modules/users/users.resolver.ts` (Thêm ResolveField `driverProfile`, `isDriverApproved`)
- Modify: `src/app.module.ts` (Import `DriversModule`, `VehiclesModule`, `StorageModule`)

**Interfaces:**
- Produces: `@RequireApprovedDriver()` Guard cho NestJS GraphQL execution context.

- [ ] **Step 1: Write unit test for RequireApprovedDriverGuard**
  Test:
  - User chưa đăng ký hồ sơ tài xế -> quăng `ForbiddenException('Bạn chưa hoàn tất xác thực hồ sơ tài xế để thực hiện hành động này.')`.
  - User có hồ sơ tài xế nhưng status `PENDING` -> quăng `ForbiddenException`.
  - User có hồ sơ `APPROVED` nhưng chưa có phương tiện nào `APPROVED` và `isActive = true` -> quăng `ForbiddenException('Bạn cần ít nhất một phương tiện đã được duyệt để đăng chuyến.')`.
  - User có hồ sơ `APPROVED` và có xe `APPROVED` -> Cho phép đi tiếp (`return true`).

- [ ] **Step 2: Implement Guard & User ResolveFields**
  Cài đặt guard và các resolve fields trên User.

- [ ] **Step 3: Run test**
  Chạy: `npx jest src/common/guards/require-approved-driver.guard.spec.ts`
  Kết quả: PASS.

- [ ] **Step 4: Commit**
  `git add src/common/guards/require-approved-driver.guard.* src/modules/users/ src/app.module.ts`
  `git commit -m "feat(security): implement RequireApprovedDriverGuard and wire up modules in app"`

---

### Task 8: End-to-End Verification & TypeScript Build

- [ ] **Step 1: Run all unit tests**
  Chạy: `npm test -- --passWithNoTests`
  Đảm bảo 100% test suites (auth, users, drivers, vehicles, storage, guards, events) đều pass.

- [ ] **Step 2: Run NestJS production build**
  Chạy: `npm run build`
  Xác nhận TypeScript biên dịch không có lỗi cú pháp hoặc missing dependencies.

- [ ] **Step 3: Final Commit & Push**
  Commit tổng hợp và đẩy code lên git repository.
