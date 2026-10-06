/**
 * Duyệt hồ sơ KYC tài xế & phương tiện bằng tài khoản ADMIN (gọi API GraphQL thật).
 *
 *   node scripts/review-kyc.js                       # liệt kê hồ sơ đang chờ duyệt
 *   node scripts/review-kyc.js approve <id> [<id>…]  # duyệt các giấy tờ theo id
 *   node scripts/review-kyc.js approve --all         # duyệt tất cả (GPLX trước, xe sau)
 *   node scripts/review-kyc.js reject <id> "Lý do"   # từ chối kèm lý do
 *
 * Env: GRAPHQL_URL (mặc định http://localhost:3000/graphql),
 *      ADMIN_EMAIL / ADMIN_PASSWORD (mặc định tài khoản admin demo).
 */
const GRAPHQL_URL = process.env.GRAPHQL_URL || 'http://localhost:3000/graphql';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@routeshare.dev';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@12345';

const TYPE_LABEL = {
  IDENTITY_CARD: 'CCCD',
  DRIVER_LICENSE: 'GPLX',
  VEHICLE_REGISTRATION: 'Cà-vẹt',
};

async function gql(query, variables, token) {
  const res = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors?.length) throw new Error(json.errors[0].message);
  return json.data;
}

async function login() {
  const data = await gql(
    `mutation ($input: SignInInput!) { signIn(input: $input) { accessToken user { role } } }`,
    { input: { identifier: ADMIN_EMAIL, password: ADMIN_PASSWORD } },
  );
  if (data.signIn.user.role !== 'ADMIN') throw new Error(`${ADMIN_EMAIL} không phải tài khoản ADMIN.`);
  return data.signIn.accessToken;
}

async function fetchPending(token) {
  const data = await gql(
    `query {
      adminPendingDriverVerifications {
        id type licenseClass documentNumber frontPhotoUrl backPhotoUrl createdAt
        driverProfile { user { fullName email phone } }
      }
      adminPendingVehicleVerifications {
        id documentType documentNumber frontPhotoUrl createdAt
        vehicle { make model plateNumber vehicleType driverProfile { user { fullName email } } }
      }
    }`,
    {},
    token,
  );
  const drivers = data.adminPendingDriverVerifications.map((v) => ({
    kind: 'driver',
    id: v.id,
    type: v.type,
    // GPLX must be approved before the vehicle (licence/vehicle compatibility check).
    order: v.type === 'DRIVER_LICENSE' ? 1 : 0,
    who: `${v.driverProfile.user.fullName} <${v.driverProfile.user.email ?? v.driverProfile.user.phone}>`,
    detail: `${TYPE_LABEL[v.type]}${v.licenseClass ? ` hạng ${v.licenseClass}` : ''} · số ${v.documentNumber}`,
    photos: [v.frontPhotoUrl, v.backPhotoUrl].filter(Boolean),
  }));
  const vehicles = data.adminPendingVehicleVerifications.map((v) => ({
    kind: 'vehicle',
    id: v.id,
    type: v.documentType,
    order: 2,
    who: `${v.vehicle.driverProfile.user.fullName} <${v.vehicle.driverProfile.user.email}>`,
    detail: `Cà-vẹt ${v.vehicle.make} ${v.vehicle.model} · ${v.vehicle.plateNumber} (${v.vehicle.vehicleType}) · số ${v.documentNumber}`,
    photos: [v.frontPhotoUrl],
  }));
  return [...drivers, ...vehicles].sort((a, b) => a.order - b.order);
}

async function review(token, item, status, rejectionReason) {
  const field = item.kind === 'driver' ? 'adminReviewDriverVerification' : 'adminReviewVehicleVerification';
  const inputType =
    item.kind === 'driver' ? 'AdminReviewDriverVerificationInput' : 'AdminReviewVehicleVerificationInput';
  await gql(
    `mutation ($input: ${inputType}!) { ${field}(input: $input) { id status } }`,
    { input: { verificationId: item.id, status, rejectionReason } },
    token,
  );
}

function printList(items) {
  if (items.length === 0) {
    console.log('✅ Không có hồ sơ nào đang chờ duyệt.');
    return;
  }
  console.log(`📋 ${items.length} giấy tờ đang chờ duyệt:\n`);
  for (const item of items) {
    console.log(`• ${item.id}`);
    console.log(`  ${item.who}`);
    console.log(`  ${item.detail}`);
    item.photos.forEach((p) => console.log(`  ảnh: ${p}`));
    console.log('');
  }
  console.log('Duyệt:   node scripts/review-kyc.js approve <id>   (hoặc --all)');
  console.log('Từ chối: node scripts/review-kyc.js reject <id> "Lý do"');
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const token = await login();
  const pending = await fetchPending(token);

  if (!command) return printList(pending);

  if (command === 'approve') {
    const targets = args[0] === '--all' ? pending : pending.filter((p) => args.includes(p.id));
    const missing = args.filter((id) => id !== '--all' && !pending.some((p) => p.id === id));
    if (missing.length) console.log(`⚠️  Không tìm thấy trong danh sách chờ: ${missing.join(', ')}`);
    for (const item of targets) {
      try {
        await review(token, item, 'APPROVED');
        console.log(`✅ Đã duyệt ${item.detail} — ${item.who}`);
      } catch (err) {
        console.log(`❌ ${item.detail}: ${err.message}`);
      }
    }
    return;
  }

  if (command === 'reject') {
    const [id, reason] = args;
    const item = pending.find((p) => p.id === id);
    if (!item) throw new Error(`Không tìm thấy giấy tờ ${id} trong danh sách chờ.`);
    if (!reason) throw new Error('Cần nhập lý do từ chối, ví dụ: reject <id> "Ảnh bị mờ"');
    await review(token, item, 'REJECTED', reason);
    console.log(`🚫 Đã từ chối ${item.detail} — lý do: ${reason}`);
    return;
  }

  throw new Error(`Lệnh không hợp lệ: ${command}`);
}

main().catch((err) => {
  console.error(`❌ ${err.message}`);
  process.exit(1);
});
