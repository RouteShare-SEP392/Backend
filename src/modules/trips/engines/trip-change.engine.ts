import { BadRequestException } from "@nestjs/common";
export type TripChangeKind =
  "RETIME" | "DRIVER_ROUTE_CHANGED" | "DRIVER_SCHEDULE_CHANGED";
export function classifyTripChange(
  original: Date,
  proposed: Date,
  toleranceMinutes: number,
  routeChanged: boolean,
): TripChangeKind {
  if (
    !Number.isFinite(original.getTime()) ||
    !Number.isFinite(proposed.getTime()) ||
    !Number.isSafeInteger(toleranceMinutes) ||
    toleranceMinutes < 0
  )
    throw new BadRequestException(
      "Thời gian hoặc chính sách đổi giờ không hợp lệ.",
    );
  return routeChanged
    ? "DRIVER_ROUTE_CHANGED"
    : Math.abs(proposed.getTime() - original.getTime()) >
        toleranceMinutes * 60000
      ? "DRIVER_SCHEDULE_CHANGED"
      : "RETIME";
}
