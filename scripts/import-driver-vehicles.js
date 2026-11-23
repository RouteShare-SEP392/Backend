const { readFile, stat } = require("node:fs/promises");
const { basename, dirname, extname, resolve } = require("node:path");

const VEHICLE_SEATS = {
  MOTORBIKE: [2, 2],
  CAR_4_SEATS: [4, 5],
  CAR_7_SEATS: [6, 9],
};
const MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};
const USAGE = `node scripts/import-driver-vehicles.js <manifest.json> [--apply]

Manifest: { "vehicles": [ ... ] }
Each entry accepts make, model, color, plateNumber, vehicleType, seatCapacity,
documentNumber, registrationFront, optional registrationBack and optional vehiclePhoto.
Image paths are relative to the manifest. Use the actual vehicle and registration documents.
Supported types: MOTORBIKE, CAR_4_SEATS, CAR_7_SEATS.
Default mode validates the manifest locally. --apply uses ROUTESHARE_GRAPHQL_URL
ROUTESHARE_DRIVER_TOKEN, and ROUTESHARE_DRIVER_EMAIL for the intended account.`;

const normalizePlate = (plate) =>
  plate.trim().toUpperCase().replace(/\s+/g, "");
const nonBlank = (value) =>
  typeof value === "string" && value.trim().length > 0;

async function imageFile(value, root, field, position) {
  if (!nonBlank(value)) throw new Error(`Xe ${position}: thiếu ${field}.`);
  const path = resolve(root, value);
  const mimeType = MIME[extname(path).toLowerCase()];
  const entry = await stat(path).catch(() => null);
  if (!mimeType || !entry?.isFile() || entry.size === 0) {
    throw new Error(
      `Xe ${position}: ${field} phải là tệp JPEG, PNG hoặc WebP có dữ liệu.`,
    );
  }
  return { path, mimeType };
}

async function loadManifest(file) {
  const payload = JSON.parse(await readFile(file, "utf8"));
  if (!Array.isArray(payload?.vehicles) || payload.vehicles.length === 0) {
    throw new Error("Manifest cần có danh sách vehicles.");
  }
  const seen = new Set();
  return Promise.all(
    payload.vehicles.map(async (entry, index) => {
      const position = index + 1;
      for (const field of [
        "make",
        "model",
        "color",
        "plateNumber",
        "documentNumber",
      ]) {
        if (!nonBlank(entry?.[field]))
          throw new Error(`Xe ${position}: thiếu ${field}.`);
      }
      const range =
        Object.hasOwn(VEHICLE_SEATS, entry.vehicleType) &&
        VEHICLE_SEATS[entry.vehicleType];
      if (
        !range ||
        !Number.isInteger(entry.seatCapacity) ||
        entry.seatCapacity < range[0] ||
        entry.seatCapacity > range[1]
      ) {
        throw new Error(`Xe ${position}: loại xe hoặc số chỗ không hợp lệ.`);
      }
      const plateNumber = normalizePlate(entry.plateNumber);
      if (seen.has(plateNumber))
        throw new Error(`Xe ${position}: trùng biển số trong manifest.`);
      seen.add(plateNumber);
      const root = dirname(resolve(file));
      const front = await imageFile(
        entry.registrationFront,
        root,
        "registrationFront",
        position,
      );
      const back =
        entry.registrationBack == null
          ? undefined
          : await imageFile(
              entry.registrationBack,
              root,
              "registrationBack",
              position,
            );
      const photo =
        entry.vehiclePhoto == null
          ? undefined
          : await imageFile(entry.vehiclePhoto, root, "vehiclePhoto", position);
      return {
        input: {
          make: entry.make.trim(),
          model: entry.model.trim(),
          color: entry.color.trim(),
          plateNumber,
          vehicleType: entry.vehicleType,
          seatCapacity: entry.seatCapacity,
        },
        documentNumber: entry.documentNumber.trim(),
        front,
        back,
        photo,
      };
    }),
  );
}

function graphqlClient(endpoint, token) {
  return async (operationName, query, variables) => {
    const response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(30000),
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ operationName, query, variables }),
    });
    if (!response.ok)
      throw new Error(`${operationName}: HTTP ${response.status}.`);
    const result = await response.json();
    if (result.errors?.length || !result.data) {
      const message = result.errors?.[0]?.message;
      throw new Error(
        `${operationName}: ${message || "Không nhận được dữ liệu."}`,
      );
    }
    return result.data;
  };
}

async function uploadImage(graphql, image, purpose) {
  const { getPresignedUploadUrl: signed } = await graphql(
    "ImportVehicleUpload",
    `
      query ImportVehicleUpload($input: PresignedUrlInput!) {
        getPresignedUploadUrl(input: $input) {
          uploadUrl
          key
        }
      }
    `,
    {
      input: {
        fileName: basename(image.path),
        mimeType: image.mimeType,
        purpose,
      },
    },
  );
  if (
    !signed?.key ||
    !signed.uploadUrl ||
    new URL(signed.uploadUrl).protocol !== "https:"
  ) {
    throw new Error("Máy chủ chưa cấp liên kết tải ảnh HTTPS hợp lệ.");
  }
  const bytes = await readFile(image.path);
  const response = await fetch(signed.uploadUrl, {
    method: "PUT",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    headers: { "content-type": image.mimeType, "x-ms-blob-type": "BlockBlob" },
    body: bytes,
  });
  if (!response.ok)
    throw new Error(`Không tải được ảnh ${purpose} (HTTP ${response.status}).`);
  return signed.key;
}

async function importVehicle(graphql, entry, existing) {
  const type = entry.input.vehicleType;
  if (existing && existing.vehicleType !== type) {
    throw new Error(`${type}: loại xe đã lưu khác với manifest.`);
  }
  if (existing?.verificationStatus === "APPROVED") {
    console.log(
      `${type}: đã duyệt${existing.isActive ? " và đang hoạt động" : ", xe đang tắt"}.`,
    );
    return;
  }
  if (
    existing?.verifications.some(
      (item) =>
        item.documentType === "VEHICLE_REGISTRATION" &&
        (item.status === "PENDING" || item.status === "APPROVED"),
    )
  ) {
    console.log(`${type}: đã có hồ sơ đăng ký. Bỏ qua để tránh gửi trùng.`);
    return;
  }
  const frontPhotoUrl = await uploadImage(
    graphql,
    entry.front,
    "VEHICLE_REGISTRATION",
  );
  const backPhotoUrl = entry.back
    ? await uploadImage(graphql, entry.back, "VEHICLE_REGISTRATION")
    : undefined;
  let vehicleId = existing?.id;
  if (!vehicleId) {
    const photoUrl = entry.photo
      ? await uploadImage(graphql, entry.photo, "VEHICLE_PHOTO")
      : undefined;
    const { createVehicle } = await graphql(
      "ImportCreateVehicle",
      `
        mutation ImportCreateVehicle($input: CreateVehicleInput!) {
          createVehicle(input: $input) {
            id
          }
        }
      `,
      { input: { ...entry.input, photoUrl } },
    );
    vehicleId = createVehicle.id;
  }
  const { submitVehicleVerification } = await graphql(
    "ImportSubmitVehicle",
    `
      mutation ImportSubmitVehicle($input: SubmitVehicleVerificationInput!) {
        submitVehicleVerification(input: $input) {
          id
          status
          vehicle {
            isActive
            verificationStatus
          }
        }
      }
    `,
    {
      input: {
        vehicleId,
        documentType: "VEHICLE_REGISTRATION",
        documentNumber: entry.documentNumber,
        frontPhotoUrl,
        backPhotoUrl,
      },
    },
  );
  const vehicle = submitVehicleVerification.vehicle;
  console.log(
    `${type}: đã nộp hồ sơ. Trạng thái xe: ${vehicle.verificationStatus}.`,
  );
}

async function main(args) {
  if (args.length === 0 || args.includes("--help")) {
    console.log(USAGE);
    return;
  }
  const [manifest, mode, ...rest] = args;
  if (
    rest.length ||
    (mode && mode !== "--apply") ||
    manifest.startsWith("--")
  ) {
    throw new Error(USAGE);
  }
  const entries = await loadManifest(manifest);
  if (mode !== "--apply") {
    console.log("Đã kiểm tra tệp. Chế độ xem trước, chưa gửi hồ sơ.");
    entries.forEach(({ input }) =>
      console.log(`- ${input.vehicleType}: ${input.seatCapacity} chỗ`),
    );
    return;
  }
  const token = process.env.ROUTESHARE_DRIVER_TOKEN;
  const url = process.env.ROUTESHARE_GRAPHQL_URL;
  const targetEmail = process.env.ROUTESHARE_DRIVER_EMAIL?.trim().toLowerCase();
  if (!token || !url || !targetEmail)
    throw new Error("Cần ROUTESHARE_DRIVER_TOKEN, ROUTESHARE_GRAPHQL_URL và ROUTESHARE_DRIVER_EMAIL.");
  const endpoint = new URL(url);
  if (
    endpoint.protocol !== "https:" &&
    !(
      endpoint.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)
    )
  ) {
    throw new Error("Dùng GraphQL qua HTTPS, hoặc HTTP trên localhost.");
  }
  const graphql = graphqlClient(endpoint, token);
  const { me, myDriverProfile, myVehicles } = await graphql(
    "ImportVehicleAccount",
    `
      query ImportVehicleAccount {
        me {
          email
        }
        myDriverProfile {
          id
        }
        myVehicles {
          id
          plateNumber
          vehicleType
          verificationStatus
          isActive
          verifications {
            documentType
            status
          }
        }
      }
    `,
  );
  if (me?.email?.toLowerCase() !== targetEmail)
    throw new Error("Token không thuộc tài khoản tài xế đích.");
  if (!myDriverProfile) throw new Error("Tài khoản chưa có hồ sơ tài xế.");
  const vehicles = new Map(
    myVehicles.map((vehicle) => [normalizePlate(vehicle.plateNumber), vehicle]),
  );
  for (const entry of entries) {
    const existing = vehicles.get(entry.input.plateNumber);
    if (existing && existing.vehicleType !== entry.input.vehicleType) {
      throw new Error("Manifest có biển số đã đăng ký với loại xe khác.");
    }
  }
  for (const entry of entries) {
    await importVehicle(graphql, entry, vehicles.get(entry.input.plateNumber));
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
