# Thiết kế Kỹ thuật: Hệ thống Tìm chuyến PostGIS Đa Trạm dừng & Điểm đón An toàn (Safe Hubs)

**Mã tài liệu**: `SPEC-2026-10-01-TRIP-SEARCH-POSTGIS-SAFE-HUBS`  
**Ngày lập**: 01/10/2026  
**Trạng thái**: Chờ duyệt (Pending Review)  
**Phạm vi**: Backend (NestJS + TypeORM + PostGIS + Redis) & Frontend-Mobile (Expo React Native)

---

## 1. Bối cảnh & Vấn đề Cần giải quyết

### 1.1. Hiện trạng & Sai lệch Nghiệp vụ Cốt lõi
RouteShare được định vị là nền tảng chia sẻ chi phí chuyến đi cho xe cá nhân (*Cost-Sharing Carpooling*), vận hành theo nguyên lý **Stop-Based Overlap** (cho phép đón/trả khách tại bất kỳ trạm dừng nào dọc hành trình của tài xế). Tuy nhiên, mã nguồn hiện tại đang tồn đọng 3 vấn đề kiến trúc nghiêm trọng:

1. **Lỗi logic tìm kiếm (Trip Search Flaw)**: Hàm `searchTrips` chỉ so sánh vị trí của khách với trạm đầu (`ORIGIN`) và trạm cuối (`DESTINATION`). Nếu tài xế đi Hà Nội $\to$ Hải Phòng và có ghé Hưng Yên, khách tìm xe từ Hưng Yên $\to$ Hải Phòng bị loại bỏ hoàn toàn ($0$ kết quả).
2. **Nút thắt hiệu năng (Performance Bottleneck)**: Toàn bộ danh sách chuyến đi được nạp vào RAM của Node.js để chạy vòng lặp tính khoảng cách bằng JavaScript (`haversineKm`), làm nghẽn Event Loop và gây nguy cơ tràn bộ nhớ (OOM) khi dữ liệu tăng trưởng.
3. **Bài toán Điểm dừng Hợp pháp (Legal & Safe Stopping Points)**: Tài xế không thể tùy tiện dừng đỗ trên lòng đường cao tốc (vi phạm khoản 3 Điều 26 Luật Giao thông Đường bộ Việt Nam) hoặc các tuyến phố cấm dừng đỗ. Cần một cơ chế chuẩn hóa các điểm đón trả an toàn (Safe Hubs) nằm trên hành lang tuyến đường.
4. **Trùng lịch tài xế (Schedule Conflict)**: Chưa có cơ chế chặn tài xế tạo nhiều chuyến đi xuất phát cùng lúc hoặc giao thoa thời gian trên cùng một phương tiện.

---

## 2. Mục tiêu Thiết kế (Design Goals)

* **Chuẩn hóa PostGIS Spatial Engine**: Thay thế 100% vòng lặp RAM bằng truy vấn không gian `ST_DWithin` trên PostgreSQL kết hợp ràng buộc chiều đi `pickup_stop.sequence_order < dropoff_stop.sequence_order`. Thời gian phản hồi mục tiêu: **< 5ms**.
* **Khớp thời gian đón thực tế**: Khớp thời gian khởi hành mong muốn của hành khách với `planned_arrival_time` tại **chính trạm đón đó**.
* **Bán kính tìm kiếm linh hoạt có trần**: Mặc định 5km, hành khách có thể tùy chỉnh và bị chặn bởi giá trị trần tối đa do Admin cấu hình (`MAX_SEARCH_RADIUS_KM`).
* **Hệ thống Điểm đón/trả Quy ước An toàn (Safe Pickup Hubs)**: Xây dựng danh mục các Hubs hợp pháp (Trạm dừng nghỉ cao tốc, Trạm thu phí, Bến xe, Sảnh TTTM lớn) và tự động gợi ý cho tài xế các Hubs nằm trong hành lang lộ trình ($\le 1\text{km}$).
* **Cơ chế Chống trùng lịch (Schedule Conflict Guard)**: Chặn tạo chuyến nếu tài xế hoặc phương tiện đã có chuyến `PUBLISHED`/`IN_PROGRESS` giao thoa với thời gian chuyến mới kèm khoảng đệm an toàn 30 phút (Admin cấu hình được).
* **Cấu hình Hệ thống Động (Dynamic System Settings)**: Module `SystemConfig` lưu cấu hình Key-Value trong Database và cache Redis (TTL 1h) để Admin cập nhật tức thì không cần redeploy code.

---

## 3. Mô hình Dữ liệu (Data Model & Schema)

### 3.1. Thực thể `PickupHub` (Bảng `pickup_hubs`)
Lưu trữ danh mục các điểm đón/trả an toàn đã được kiểm định thực tế:

```typescript
@Entity('pickup_hubs')
export class PickupHub {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'name', type: 'varchar', length: 255 })
  name: string; // VD: 'Trạm dừng nghỉ V52 Hải Dương'

  @Column({ name: 'address', type: 'text' })
  address: string;

  @Column({
    name: 'hub_type',
    type: 'enum',
    enum: ['REST_AREA', 'TOLL_BOOTH', 'TRANSIT_STATION', 'COMMERCIAL_CENTER', 'GAS_STATION'],
  })
  hubType: string;

  @Column({ name: 'latitude', type: 'decimal', precision: 10, scale: 7 })
  latitude: number;

  @Column({ name: 'longitude', type: 'decimal', precision: 10, scale: 7 })
  longitude: number;

  @Index({ spatial: true })
  @Column({
    type: 'geometry',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
  })
  location: any;

  @Column({ name: 'city', type: 'varchar', length: 100 })
  city: string; // 'Hà Nội', 'Hải Dương', 'Hải Phòng'...

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
```

### 3.2. Thực thể `SystemConfig` (Bảng `system_configs`)
Lưu trữ các tham số vận hành có thể thay đổi linh hoạt:

```typescript
@Entity('system_configs')
export class SystemConfig {
  @PrimaryColumn({ name: 'config_key', type: 'varchar', length: 100 })
  configKey: string;

  @Column({ name: 'config_value', type: 'text' })
  configValue: string;

  @Column({ name: 'description', type: 'text', nullable: true })
  description: string;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
```

**Các Key khởi tạo ban đầu**:
* `DEFAULT_SEARCH_RADIUS_KM`: `'5'` (Bán kính tìm kiếm mặc định).
* `MAX_SEARCH_RADIUS_KM`: `'5'` (Trần bán kính tối đa Admin cho phép).
* `TRIP_SCHEDULE_BUFFER_MINUTES`: `'30'` (Thời gian đệm an toàn chống trùng lịch tài xế).

### 3.3. Cập nhật `CreateTripInput`
```typescript
@InputType()
export class CreateTripInput {
  // ... các trường hiện tại ...
  @Field(() => [TripStopInput], {
    nullable: true,
    description: 'Danh sách các trạm dừng an toàn (Safe Hubs) được chọn trên lộ trình',
  })
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => TripStopInput)
  waypoints?: TripStopInput[];
}
```

---

## 4. Thiết kế Chi tiết & Luồng Dữ liệu (Data Flow)

### 4.1. Luồng Gợi ý Safe Hubs khi Tạo Chuyến (Mobile & Backend)
1. Tài xế chọn Điểm xuất phát (`Origin`) và Điểm đến (`Destination`) tại Bước 2 màn hình `publish.tsx`.
2. Frontend gọi Query GraphQL `suggestedPickupHubs(routeCoordinates: [LatLngInput!]!, corridorRadiusMeters: 1000)`.
3. Backend thực thi truy vấn PostGIS:
   ```sql
   SELECT hub.*,
          ST_Distance(
            hub.location::geography, 
            ST_SetSRID(ST_GeomFromGeoJSON(:lineGeoJson), 4326)::geography
          ) AS distance_to_route_meters
   FROM pickup_hubs hub
   WHERE hub.is_active = true
     AND ST_DWithin(
       hub.location::geography,
       ST_SetSRID(ST_GeomFromGeoJSON(:lineGeoJson), 4326)::geography,
       :corridorRadiusMeters
     )
   ORDER BY ST_LineLocatePoint(
     ST_SetSRID(ST_GeomFromGeoJSON(:lineGeoJson), 4326), 
     hub.location
   ) ASC;
   ```
4. Các Hubs trả về được tự động sắp xếp theo thứ tự địa lý từ đầu chuyến đến cuối chuyến nhờ hàm `ST_LineLocatePoint`.
5. Mobile hiển thị danh sách các Hubs dưới dạng Checkbox/Badge. Tài xế tick chọn các điểm muốn đón khách.

### 4.2. Luồng Kiểm tra Trùng lịch Tạo Chuyến (`validateNoScheduleConflict`)
Trước khi lưu chuyến đi, `TripsService` thực thi kiểm tra:
1. Lấy `bufferMinutes = await this.systemConfigService.getNumber('TRIP_SCHEDULE_BUFFER_MINUTES', 30)`.
2. Khoảng thời gian bảo vệ của chuyến mới:
   $$\text{windowStart} = \text{departureTime} - \text{bufferMinutes}$$
   $$\text{windowEnd} = \text{estimatedArrivalTime} + \text{bufferMinutes}$$
3. Truy vấn tìm kiếm chuyến đi xung đột:
   ```sql
   SELECT id FROM trips
   WHERE (driver_id = :driverId OR vehicle_id = :vehicleId)
     AND status IN ('PUBLISHED', 'IN_PROGRESS')
     AND departure_time <= :windowEnd
     AND estimated_arrival_time >= :windowStart;
   ```
4. Nếu tìm thấy $\ge 1$ chuyến $\to$ Báo lỗi `BadRequestException('Tài xế hoặc phương tiện đã có chuyến đi khác trong khung giờ này (cần cách tối thiểu 30 phút để nghỉ ngơi)')`.

### 4.3. Luồng Tìm kiếm Chuyến đi PostGIS (`searchTrips`)
1. Xác định bán kính đón/trả:
   $$\text{maxCeiling} = \text{await systemConfigService.getNumber('MAX\_SEARCH\_RADIUS\_KM', 5)}$$
   $$\text{pickupRadius} = \min(\text{input.maxPickupRadiusKm} \parallel 5, \text{maxCeiling}) \times 1000 \text{ (mét)}$$
   $$\text{dropoffRadius} = \min(\text{input.maxDropoffRadiusKm} \parallel 5, \text{maxCeiling}) \times 1000 \text{ (mét)}$$
2. Khung giờ tìm kiếm:
   $$\text{windowStart} = \text{requestedDepartureTime} - \text{timeWindowMinutes}$$
   $$\text{windowEnd} = \text{requestedDepartureTime} + \text{timeWindowMinutes}$$
3. Câu truy vấn PostGIS thực thi:
   ```typescript
   const qb = this.dataSource
     .getRepository(Trip)
     .createQueryBuilder('trip')
     .innerJoinAndSelect('trip.stops', 'stops')
     .leftJoinAndSelect('trip.pricing', 'pricing')
     .leftJoinAndSelect('trip.vehicle', 'vehicle')
     .leftJoinAndSelect('trip.driver', 'driver')
     .innerJoin('trip.stops', 'pickup_stop')
     .innerJoin('trip.stops', 'dropoff_stop')
     .where('trip.status = :status', { status: TripStatus.PUBLISHED })
     .andWhere('trip.availableSeats >= :seatsNeeded', { seatsNeeded: input.seatsNeeded })
     .andWhere('pickup_stop.sequenceOrder < dropoff_stop.sequenceOrder')
     .andWhere(
       `ST_DWithin(
         pickup_stop.location::geography,
         ST_SetSRID(ST_Point(:originLng, :originLat), 4326)::geography,
         :pickupRadiusMeters
       )`,
       { originLng: input.origin.longitude, originLat: input.origin.latitude, pickupRadiusMeters: pickupRadius },
     )
     .andWhere(
       `ST_DWithin(
         dropoff_stop.location::geography,
         ST_SetSRID(ST_Point(:destLng, :destLat), 4326)::geography,
         :dropoffRadiusMeters
       )`,
       { destLng: input.destination.longitude, destLat: input.destination.latitude, dropoffRadiusMeters: dropoffRadius },
     )
     .andWhere('pickup_stop.plannedArrivalTime >= :windowStart', { windowStart })
     .andWhere('pickup_stop.plannedArrivalTime <= :windowEnd', { windowEnd });
   ```
4. Map kết quả trả về `TripSearchMatch`:
   * `nearestPickupLabel`: Tên của `pickup_stop` thực tế tìm thấy (có thể là tên Hub hoặc tên trạm trung gian).
   * `nearestPickupDistanceKm`: Khoảng cách thực tế từ vị trí khách đến trạm đón.
   * `isBestMatch`: `true` nếu `pickupDistance <= 2km` và `dropoffDistance <= 2km`.

---

## 5. Kế hoạch Kiểm thử & Đảm bảo Chất lượng (TDD)

1. **Unit Test `SystemConfigService`**:
   * Đọc giá trị mặc định khi chưa có DB.
   * Ghi đè cấu hình mới và tự động cập nhật cache Redis.
2. **Unit Test `TripsService.createTrip`**:
   * Kiểm tra tạo chuyến kèm danh sách Safe Hubs $\implies$ lưu đầy đủ thứ tự `sequenceOrder` tăng dần từ Origin $\to$ Hubs $\to$ Destination.
   * Kiểm tra tạo chuyến trùng lịch (cùng tài xế hoặc xe trong vòng 30 phút) $\implies$ ném `BadRequestException`.
3. **Unit Test `TripsService.searchTrips`**:
   * Khách tìm điểm đón trùng với Safe Hub trung gian $\implies$ tìm thấy chuyến đi chính xác.
   * Khách tìm chuyến ngược chiều (`pickup.sequenceOrder > dropoff.sequenceOrder`) $\implies$ kết quả rỗng.
   * Khách tìm ngoài bán kính trần tối đa $\implies$ tự động bị giới hạn về `MAX_SEARCH_RADIUS_KM`.
4. **Kiểm thử Mobile**:
   * Xác nhận màn hình `use-publish-trip.ts` không còn đoạn hardcode gán `25km` khi mất mạng.

---

## 6. Living Document Updates

Theo quy định tại **Rule 1 & Rule 6** của [AGENTS.md](../../../AGENTS.md):
- Quy tắc PostGIS Stop-Based Matching đa trạm dừng, Safe Hubs và Buffer 30 phút chống trùng lịch sẽ được cập nhật đồng bộ vào `ROUTESHARE_MASTER_CONTEXT.md` (root và Backend).
