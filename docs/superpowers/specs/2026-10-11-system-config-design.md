# Thiết kế System Config BE — đợt 1

Trạng thái: chờ người dùng duyệt bản thiết kế này trước khi lập implementation plan.

## Mục tiêu và phạm vi đã thống nhất
Admin sửa chính sách qua BE; app đọc GraphQL có field cố định; BE áp dụng cùng cấu hình cho đăng/tìm chuyến. Đồng nghiệp triển khai giao diện admin. Đợt này chỉ triển khai BE, không sửa FE; cung cấp contract để FE tích hợp. Chưa có SettingsModule trong repo.

Bốn tham số: giá sàn, giá trần mỗi km, bán kính tìm mặc định và thời gian tối thiểu từ tạo chuyến tới khởi hành. Không triển khai phí nền tảng, booking timeout, chế tài strike, cache Redis, subscription hay lịch sử version.

## Lựa chọn kiến trúc
Giữ bảng key/value trong master context và thêm SettingsModule thuộc Modular Monolith. SettingsService quản lý ánh xạ và validation; resolver chỉ dịch request/context. Các bảng trips/booking/payment không có settings_id. Không phát domain event cho CRUD cấu hình.

So với bảng nhiều cột, key/value tránh migration khi bổ sung key nhưng phải chuyển kiểu tại BE. So với API key/value tùy ý, GraphQL có kiểu giảm lỗi tích hợp và giới hạn phạm vi admin sửa. Registry tĩnh trong BE đủ cho MVP, không cần framework cấu hình hoặc dependency mới. Phạm vi nhỏ giảm rủi ro timeline 03/2027; các module nghiệp vụ chưa hoàn thiện được nối ở đợt sau.

## Registry và giá trị
| GraphQL field | DB setting_key | Mặc định | Validation đề xuất |
|---|---|---:|---|
| minCostPerKm | min_cost_per_km | 800 | Số hữu hạn, > 0, không vượt Number.MAX_SAFE_INTEGER |
| maxCostPerKm | max_cost_per_km | 2500 | Như giá sàn; minCostPerKm <= maxCostPerKm |
| defaultSearchRadiusMeters | default_search_radius_meters | 5000 | Số nguyên 500..5000, phù hợp lower bound tìm kiếm hiện có |
| minDepartureLeadMinutes | min_departure_lead_minutes | 15 | Số nguyên 1..1440; giới hạn một ngày là lựa chọn thiết kế cần duyệt |

maxSearchRadiusMeters = 5000 là trần cố định, trả cho app nhưng admin không sửa. Giữ đơn vị search input hiện tại là km, settings là mét; SettingsService/TripsService chuyển rõ ràng, không đổi contract coordinates hoặc time window.

Registry chứa DB key, field, default, description và kiểm tra kiểu/giới hạn. FE chỉ biết field GraphQL; không nhận hoặc gửi setting_key. Không cho admin tạo key mới, xóa key hoặc lưu null/trống.

## Database và migration
system_settings: id uuid PK; setting_key varchar unique not null; setting_value text not null; description text nullable; updated_by uuid nullable FK users.id; created_at/updated_at timestamp not null. Kiểm tra migrations/database trước triển khai để tránh tạo trùng bảng. Migration tạo bảng nếu chưa tồn tại và seed đúng 4 key bằng INSERT ... ON CONFLICT DO NOTHING, không ghi đè cấu hình đã có. Dùng TypeORM migration, không synchronize.

## Đọc và fallback
SettingsService.getAppSettings() đọc 4 key trong một query, trả object kiểu AppSettings. Thiếu dòng thì dùng registry default theo từng field. Dòng tồn tại nhưng trống, không phải số, vượt giới hạn hoặc bộ giá min > max là cấu hình hỏng: trả lỗi tiếng Việt và không thực thi tạo/tìm chuyến. Database lỗi cũng báo lỗi; không coi lỗi query là cấu hình thiếu. Không dùng value || default vì 0 phải được validation phát hiện.

Mỗi thao tác tạo/tìm chuyến đọc một snapshot và dùng snapshot đó xuyên suốt validation. Không query từng key; không cache đợt đầu. AppSettings trả đầy đủ giá trị hiệu lực, gồm maxSearchRadiusMeters cố định. Không lộ SQL, credentials, token hoặc lỗi TypeORM.

## GraphQL contract
Queries:
- appSettings: AppSettings! — GqlJwtGuard; mọi tài khoản đăng nhập, kể cả chưa xác minh điện thoại, được đọc.
- adminSystemSettings: AppSettings! — GqlJwtGuard trước RolesGuard, role ADMIN. Cùng dữ liệu hiệu lực; DB giữ metadata người/thời điểm sửa, chưa cung cấp lịch sử audit trong API đợt này.

AppSettings gồm minCostPerKm: Float!, maxCostPerKm: Float!, defaultSearchRadiusMeters: Int!, maxSearchRadiusMeters: Int!, minDepartureLeadMinutes: Int!.

Mutation: updateSystemSettings(input: UpdateSystemSettingsInput!): AppSettings! — chỉ ADMIN. Input chứa 4 field tùy chọn có kiểu tương ứng; omission giữ nguyên, null bị từ chối, input rỗng bị từ chối. Không nhận adminId, setting_key, maxSearchRadiusMeters hoặc field khác.

Ví dụ:
```graphql
query { appSettings { minCostPerKm maxCostPerKm defaultSearchRadiusMeters maxSearchRadiusMeters minDepartureLeadMinutes } }
mutation { updateSystemSettings(input: { minCostPerKm: 1000, maxCostPerKm: 2500 }) { minCostPerKm maxCostPerKm } }
```

## Ghi và concurrency
Mutation chạy một transaction và lấy một PostgreSQL transaction advisory lock cố định dành riêng cho cập nhật settings. Đây là đường ghi duy nhất; lock bảo vệ cả trường hợp key chưa có dòng, tránh race mà FOR UPDATE không khóa được dòng vắng mặt. Đọc raw settings sau lock, ghép input với dữ liệu hiện tại/default, chuyển kiểu và validate toàn bộ candidate trước khi ghi. Cho phép admin thay thế chính dòng lỗi; candidate còn giá trị lỗi thì không ghi.

Upsert chỉ field được gửi, cập nhật updated_by từ JWT và updated_at bằng thời gian server. Không thay metadata các key không chỉnh. Toàn bộ request rollback khi bất kỳ ghi nào lỗi; response là candidate hiệu lực vừa ghi. Hai admin ghi tuần tự, bộ giá luôn hợp lệ; admin sau ghi đè field trùng là hành vi last-write-wins trong MVP. Không hứa optimistic conflict detection hoặc hiệu lực đồng thời trên các request đã bắt đầu trước commit.

## Tích hợp TripsModule
Import SettingsModule và inject SettingsService. Giới hạn giá nghiệp vụ đọc từ snapshot trong createTrip; DTO bỏ @Min(500)/@Max(3000) cố định, giữ kiểm tra số hữu hạn và dương. Thời gian tạo tối thiểu dùng minDepartureLeadMinutes; không đổi departure reminder/no-show grace, dù chúng cũng đang dùng 15 phút.

Search input bỏ cả GraphQL defaultValue và property initializer 5km cho pickup/dropoff radius; nullable/omission/null dùng defaultSearchRadiusMeters / 1000. Bán kính gửi rõ ràng giữ lower bound 0.5km và bị clamp ở trần cố định 5km theo hành vi hiện có. Chỉ dùng configured default cho field bị bỏ qua. Query PostGIS, time-window và stop sequence giữ nguyên.

Cấu hình mới áp dụng cho request mới đọc cấu hình sau commit. Không sửa giá hoặc giờ khởi hành chuyến đã đăng. Không reschedule delayed jobs cũ. Các request đang chạy giữ snapshot đã đọc.

## Tích hợp FE/admin do đồng nghiệp thực hiện
Giao diện dùng field typed trong GraphQL, không phụ thuộc key DB. Đọc lại appSettings khi mở màn hình đăng/tìm chuyến; không giả định có realtime push. FE muốn dùng bán kính mặc định mới phải bỏ radius khỏi search input nếu người dùng chưa chọn; client cũ gửi 5km luôn sẽ vẫn được xem là chọn 5km. BE giữ kiểm tra cuối; app cache cũ không có quyền bỏ qua chính sách. Nếu client không lấy được cấu hình và không có dữ liệu trước đó thì báo lỗi/thử lại; fallback cho thiếu DB row nằm ở BE.

## Kiểm chứng
- Registry/defaults: thiếu tất cả hoặc từng key; null/trống/NaN/Infinity; giá đảo; radius ngoài giới hạn; lead không nguyên; không query từng key.
- Admin: JWT/role, không trust adminId, input unknown/null/rỗng, partial update giữ field khác, rollback, concurrent update cả khi row vắng mặt, sửa được dòng hỏng khi candidate hợp lệ.
- GraphQL: trả typed values và fixed ceiling; config không bị frontend gửi tùy ý; search omission qua GraphQL thực sự tới service.
- Trips: giá và giờ theo cấu hình, trường hợp biên, pickup/dropoff mặc định độc lập, explicit radius và clamp, không đổi reminder/grace, không cập nhật trip cũ.
- Nest DI: SettingsModule import vào TripsModule, entity đăng ký cả runtime và CLI data source; migration chạy/revert trên PostgreSQL local/test có mục tiêu, không test suite Azure.
- Typecheck/build và unit test liên quan; test migration/lock/rollback database thật phải có kết quả riêng, không suy diễn từ repository mock.

## Tổ chức triển khai
Thực hiện ở feat/system-config, inline, commit theo phần có thể kiểm chứng. Giữ thay đổi schema.gql và scripts đang có ngoài phạm vi. Schema GraphQL regenerate cần đối chiếu diff và chỉ stage phần thuộc feature. Không tự merge vào main. Kế hoạch chi tiết chỉ viết sau khi người dùng duyệt spec này.
