/** Dev/test maintenance. Preview: node scripts/reset-driver-account.js --email <email>
 * Apply: add --apply. Refuses users with trips or violations; never erases accountability.
 */
async function resetDriverAccount(client, email, apply = false) {
  await client.query('BEGIN');
  try {
    const users = await client.query('SELECT id, email FROM users WHERE LOWER(email) = LOWER($1) FOR UPDATE', [email]);
    if (users.rows.length !== 1) throw new Error('Không tìm thấy một tài khoản duy nhất.');
    const user = users.rows[0];
    const profiles = await client.query('SELECT id FROM driver_profiles WHERE user_id = $1 FOR UPDATE', [user.id]);
    const profile = profiles.rows[0];
    const vehicles = profile
      ? await client.query('SELECT id FROM vehicles WHERE driver_profile_id = $1 FOR UPDATE', [profile.id])
      : { rows: [] };
    const vehicleIds = vehicles.rows.map((vehicle) => vehicle.id);
    const history = await client.query(
      'SELECT EXISTS(SELECT 1 FROM trips WHERE driver_id = $1 OR vehicle_id = ANY($2::uuid[])) OR EXISTS(SELECT 1 FROM driver_violations WHERE driver_id = $1) AS present',
      [user.id, vehicleIds],
    );
    if (history.rows[0].present) throw new Error('Tài khoản có lịch sử chuyến đi hoặc vi phạm; không được phép reset.');
    const summary = {
      email: user.email,
      vehicles: vehicleIds.length,
      applied: apply,
    };
    if (!apply) {
      await client.query('ROLLBACK');
      return summary;
    }
    if (profile) {
      await client.query('DELETE FROM vehicle_verifications WHERE vehicle_id = ANY($1::uuid[])', [vehicleIds]);
      await client.query('DELETE FROM vehicles WHERE driver_profile_id = $1', [profile.id]);
      await client.query('DELETE FROM driver_verifications WHERE driver_profile_id = $1', [profile.id]);
      await client.query('DELETE FROM driver_profiles WHERE id = $1', [profile.id]);
    }
    await client.query(
      'UPDATE users SET is_identity_verified = false, rating_as_driver = 5.0, total_rides_as_driver = 0 WHERE id = $1',
      [user.id],
    );
    await client.query('COMMIT');
    return summary;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

function parseOptions(args, environment) {
  if (!['development', 'test'].includes(environment))
    throw new Error('Chỉ được reset tài khoản trong môi trường development hoặc test.');
  const index = args.indexOf('--email');
  const email = index >= 0 ? args[index + 1] : undefined;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Cần cung cấp --email hợp lệ.');
  const remaining = args.filter((_value, position) => position !== index && position !== index + 1);
  if (remaining.some((value) => value !== '--apply') || remaining.length > 1) throw new Error('Tham số không hợp lệ.');
  return { email, apply: remaining.includes('--apply') };
}

async function main() {
  require('dotenv').config();
  const { Client } = require('pg');
  const { email, apply } = parseOptions(process.argv.slice(2), process.env.NODE_ENV);
  const client = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : false,
  });
  await client.connect();
  try {
    const result = await resetDriverAccount(client, email, apply);
    console.log(`${result.applied ? 'Đã reset' : 'Xem trước'}: ${result.email}; ${result.vehicles} phương tiện.`);
  } finally {
    await client.end();
  }
}

module.exports = { resetDriverAccount, parseOptions };
if (require.main === module)
  main().catch(() => {
    console.error(
      'Không thể reset tài khoản. Kiểm tra môi trường, tài khoản và lịch sử dữ liệu; thay đổi chưa hoàn tất đã được rollback.',
    );
    process.exitCode = 1;
  });
