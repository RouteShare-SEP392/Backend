import { BadRequestException } from "@nestjs/common";

const DAY_MS = 86400000;
const VIETNAM_OFFSET_MS = 7 * 3600000;

/** Vietnam calendar dates: today through today + 7; end is exclusive. */
export function tripHorizon(now = Date.now()) {
  const start =
    Math.floor((now + VIETNAM_OFFSET_MS) / DAY_MS) * DAY_MS - VIETNAM_OFFSET_MS;
  return { start, end: start + 8 * DAY_MS };
}

export function assertTripHorizon(departure: Date, now = Date.now()): void {
  const { start, end } = tripHorizon(now);
  const time = departure.getTime();
  if (!Number.isFinite(time) || time < start || time >= end) {
    throw new BadRequestException(
      "Chỉ được đăng hoặc tìm chuyến từ hôm nay đến hết 7 ngày tiếp theo.",
    );
  }
}
