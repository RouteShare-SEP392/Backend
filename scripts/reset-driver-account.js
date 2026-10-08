require('dotenv').config();
const { Client } = require('pg');

async function main() {
  const targetEmail = 'nguyenduongphuochuy2k4@gmail.com';

  const client = new Client({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  });

  await client.connect();
  console.log('Connected to PostgreSQL Database.');

  try {
    // 1. Find the user
    const userRes = await client.query(
      'SELECT id, email, full_name, role, is_identity_verified, is_phone_verified FROM users WHERE LOWER(email) = LOWER($1)',
      [targetEmail]
    );

    if (userRes.rows.length === 0) {
      console.log(`❌ Không tìm thấy người dùng có email: ${targetEmail}`);
      return;
    }

    const user = userRes.rows[0];
    console.log(`🔍 Tìm thấy User: ${user.full_name} (${user.id}) | Email: ${user.email}`);

    // 2. Find driver profile
    const profileRes = await client.query(
      'SELECT id, verification_status FROM driver_profiles WHERE user_id = $1',
      [user.id]
    );

    if (profileRes.rows.length > 0) {
      const profile = profileRes.rows[0];
      console.log(`📋 Tìm thấy Driver Profile: ${profile.id} (Status: ${profile.verification_status})`);

      // 2.1 Find vehicles
      const vehiclesRes = await client.query(
        'SELECT id, plate_number, make, model FROM vehicles WHERE driver_profile_id = $1',
        [profile.id]
      );
      const vehicleIds = vehiclesRes.rows.map((v) => v.id);

      if (vehicleIds.length > 0) {
        console.log(`🚗 Tìm thấy ${vehicleIds.length} xe:`, vehiclesRes.rows.map(r => `${r.make} ${r.model} (${r.plate_number})`));

        // Delete vehicle verifications
        const deletedVehicleVerifs = await client.query(
          'DELETE FROM vehicle_verifications WHERE vehicle_id = ANY($1::uuid[])',
          [vehicleIds]
        );
        console.log(`🗑️ Đã xóa ${deletedVehicleVerifs.rowCount} giấy tờ xác thực xe (vehicle_verifications).`);

        // Delete trips associated with these vehicles or this driver (if any)
        try {
          const deletedTrips = await client.query(
            'DELETE FROM trips WHERE driver_id = $1 OR vehicle_id = ANY($2::uuid[])',
            [user.id, vehicleIds]
          );
          console.log(`🗑️ Đã xóa ${deletedTrips.rowCount} chuyến đi (trips) liên quan.`);
        } catch (e) {
          console.log('ℹ️ Bỏ qua xóa trips hoặc không có bảng trips liên quan:', e.message);
        }

        // Delete vehicles
        const deletedVehicles = await client.query(
          'DELETE FROM vehicles WHERE driver_profile_id = $1',
          [profile.id]
        );
        console.log(`🗑️ Đã xóa ${deletedVehicles.rowCount} phương tiện (vehicles).`);
      }

      // 2.2 Delete driver verifications (CCCD, GPLX)
      const deletedDriverVerifs = await client.query(
        'DELETE FROM driver_verifications WHERE driver_profile_id = $1',
        [profile.id]
      );
      console.log(`🗑️ Đã xóa ${deletedDriverVerifs.rowCount} giấy tờ xác thực tài xế (driver_verifications: CCCD, GPLX).`);

      // 2.3 Delete driver profile
      await client.query('DELETE FROM driver_profiles WHERE id = $1', [profile.id]);
      console.log(`🗑️ Đã xóa Driver Profile (${profile.id}).`);
    } else {
      console.log('ℹ️ Người dùng chưa có Driver Profile trong database.');
    }

    // 3. Reset driver-specific counters & identity flag on users table
    await client.query(
      `UPDATE users 
       SET is_identity_verified = false,
           rating_as_driver = 5.0,
           total_rides_as_driver = 0
       WHERE id = $1`,
      [user.id]
    );
    console.log(`✅ Đã reset tài khoản [${user.email}] về trạng thái User thuần (Hành khách)!`);

  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('❌ Lỗi:', err);
  process.exit(1);
});
