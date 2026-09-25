const { Client } = require('pg');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const TARGET_USER_ID = '26e58300-209c-4923-84da-c166f14a2d28';

async function seedDriver() {
  const client = new Client({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  });

  try {
    console.log(`🔌 Kết nối tới cơ sở dữ liệu ${process.env.DB_HOST}...`);
    await client.connect();
    console.log('✅ Kết nối thành công!');

    // 1. Kiểm tra User tồn tại
    const userRes = await client.query('SELECT id, phone, email, full_name FROM users WHERE id = $1', [
      TARGET_USER_ID,
    ]);

    if (userRes.rows.length === 0) {
      console.error(`❌ Không tìm thấy user với id: ${TARGET_USER_ID}`);
      process.exit(1);
    }

    const user = userRes.rows[0];
    console.log(`👤 Tìm thấy User: ${user.full_name || 'Chưa đặt tên'} (${user.phone || user.email})`);

    // 2. Cập nhật User đủ điều kiện KYC
    await client.query(
      `UPDATE users 
       SET is_phone_verified = true, 
           is_identity_verified = true, 
           status = 'ACTIVE' 
       WHERE id = $1`,
      [TARGET_USER_ID],
    );
    console.log('✅ Đã cập nhật trạng thái User: is_phone_verified = true, is_identity_verified = true');

    // 3. Upsert Driver Profile
    let driverProfileId;
    const existingProfileRes = await client.query(
      'SELECT id FROM driver_profiles WHERE user_id = $1',
      [TARGET_USER_ID],
    );

    if (existingProfileRes.rows.length > 0) {
      driverProfileId = existingProfileRes.rows[0].id;
      await client.query(
        `UPDATE driver_profiles 
         SET verification_status = 'APPROVED', 
             verified_at = NOW(), 
             experience_years = 5,
             bio = 'Tài xế thân thiện, lái xe cẩn thận, 5 năm kinh nghiệm.'
         WHERE id = $1`,
        [driverProfileId],
      );
      console.log(`✅ Đã cập nhật DriverProfile hiện có (${driverProfileId}) thành APPROVED`);
    } else {
      const newProfileRes = await client.query(
        `INSERT INTO driver_profiles (user_id, verification_status, verified_at, experience_years, bio)
         VALUES ($1, 'APPROVED', NOW(), 5, 'Tài xế thân thiện, lái xe cẩn thận, 5 năm kinh nghiệm.')
         RETURNING id`,
        [TARGET_USER_ID],
      );
      driverProfileId = newProfileRes.rows[0].id;
      console.log(`✅ Đã tạo mới DriverProfile (${driverProfileId}) với trạng thái APPROVED`);
    }

    // 4. Thêm Driver Verifications (CCCD & GPLX)
    const cccdFront = 'https://images.unsplash.com/photo-1578836537282-3171d77f8632?w=800&auto=format&fit=crop&q=80';
    const cccdBack = 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?w=800&auto=format&fit=crop&q=80';
    const blxFront = 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?w=800&auto=format&fit=crop&q=80';
    const blxBack = 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?w=800&auto=format&fit=crop&q=80';

    // Xóa xác thực cũ nếu có để tránh trùng lặp
    await client.query('DELETE FROM driver_verifications WHERE driver_profile_id = $1', [driverProfileId]);

    await client.query(
      `INSERT INTO driver_verifications (driver_profile_id, type, document_number, front_photo_url, back_photo_url, status, reviewed_at)
       VALUES 
       ($1, 'IDENTITY_CARD', '079099001234', $2, $3, 'APPROVED', NOW()),
       ($1, 'DRIVER_LICENSE', '790123456789', $4, $5, 'APPROVED', NOW())`,
      [driverProfileId, cccdFront, cccdBack, blxFront, blxBack],
    );

    // Cập nhật license_class cho bằng lái B2
    await client.query(
      `UPDATE driver_verifications 
       SET license_class = 'B2' 
       WHERE driver_profile_id = $1 AND type = 'DRIVER_LICENSE'`,
      [driverProfileId],
    );
    console.log('✅ Đã tạo giấy tờ xác thực tài xế: CCCD (079099001234) & Bằng lái xe B2 (790123456789) - APPROVED');

    // 5. Thêm/Cập nhật Phương tiện (Vehicle)
    const vehiclePhoto = 'https://images.unsplash.com/photo-1549399542-7e3f8b79c341?w=800&auto=format&fit=crop&q=80';
    const cavetFront = 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=800&auto=format&fit=crop&q=80';
    const cavetBack = 'https://images.unsplash.com/photo-1450133064473-71024230f91b?w=800&auto=format&fit=crop&q=80';
    const plateNumber = '51K99988';

    let vehicleId;
    const existingVehicleRes = await client.query(
      'SELECT id FROM vehicles WHERE plate_number = $1 OR driver_profile_id = $2',
      [plateNumber, driverProfileId],
    );

    if (existingVehicleRes.rows.length > 0) {
      vehicleId = existingVehicleRes.rows[0].id;
      await client.query(
        `UPDATE vehicles 
         SET driver_profile_id = $1,
             make = 'Toyota',
             model = 'Vios',
             year = 2022,
             color = 'Trắng',
             plate_number = $2,
             vehicle_type = 'CAR_4_SEATS',
             seat_capacity = 5,
             photo_url = $3,
             comfort_features = ARRAY['Máy lạnh', 'Cổng sạc USB', 'Wifi di động']::text[],
             verification_status = 'APPROVED',
             verified_at = NOW(),
             is_active = true
         WHERE id = $4`,
        [driverProfileId, plateNumber, vehiclePhoto, vehicleId],
      );
      console.log(`✅ Đã cập nhật phương tiện hiện có (${vehicleId}) Toyota Vios 51K-999.88 - APPROVED & ACTIVE`);
    } else {
      const newVehicleRes = await client.query(
        `INSERT INTO vehicles (
           driver_profile_id, make, model, year, color, plate_number, 
           vehicle_type, seat_capacity, photo_url, comfort_features, 
           verification_status, verified_at, is_active
         )
         VALUES (
           $1, 'Toyota', 'Vios', 2022, 'Trắng', $2, 
           'CAR_4_SEATS', 5, $3, ARRAY['Máy lạnh', 'Cổng sạc USB', 'Wifi di động']::text[], 
           'APPROVED', NOW(), true
         )
         RETURNING id`,
        [driverProfileId, plateNumber, vehiclePhoto],
      );
      vehicleId = newVehicleRes.rows[0].id;
      console.log(`✅ Đã tạo mới phương tiện (${vehicleId}) Toyota Vios 51K-999.88 - APPROVED & ACTIVE`);
    }

    // 6. Thêm giấy đăng ký xe (Cà-vẹt)
    await client.query('DELETE FROM vehicle_verifications WHERE vehicle_id = $1', [vehicleId]);
    await client.query(
      `INSERT INTO vehicle_verifications (
         vehicle_id, document_type, document_number, front_photo_url, back_photo_url, status, reviewed_at
       )
       VALUES ($1, 'VEHICLE_REGISTRATION', 'DKX-51K99988', $2, $3, 'APPROVED', NOW())`,
      [vehicleId, cavetFront, cavetBack],
    );
    console.log('✅ Đã tạo giấy tờ kiểm định xe: Cà-vẹt xe (DKX-51K99988) - APPROVED');

    console.log('\n🎉 TẤT CẢ DỮ LIỆU ĐÃ ĐƯỢC CHÈN HOÀN TẤT!');
    console.log(`✨ Tài xế userId: ${TARGET_USER_ID} đã đủ điều kiện 100% để đăng chuyến đi ngay trên app!`);
  } catch (err) {
    console.error('❌ Lỗi khi chèn dữ liệu:', err);
  } finally {
    await client.end();
  }
}

seedDriver();
