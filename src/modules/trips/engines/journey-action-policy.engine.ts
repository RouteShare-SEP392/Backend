import { ActiveMilestone } from "../dto/active-trip.dto";
import {
  distanceMeters,
  GpsPolicy,
  isUsable,
  RouteProgress,
} from "./route-progress.engine";

export function passedPendingStop(
  next: ActiveMilestone | undefined,
  position: RouteProgress,
  proximityMeters: number,
): boolean {
  return (
    !!next &&
    next.type !== "DESTINATION" &&
    position.routeMeters - next.routeMeters > proximityMeters
  );
}

export function journeyActionPolicy(
  next: ActiveMilestone | undefined,
  position: RouteProgress | null,
  policy: GpsPolicy & { activeProximityMeters: number },
  now: Date,
) {
  const result = {
    nextMilestoneId: next?.id,
    allowedActions: [] as string[],
    actionBlockedReason: undefined as string | undefined,
  };
  if (!next)
    return { ...result, actionBlockedReason: "Chưa có điểm tiếp theo." };
  if (
    !isUsable(position, policy, now.getTime()) ||
    position.accuracyMeters > policy.activeGpsAccuracyMeters
  )
    return {
      ...result,
      actionBlockedReason: "Cần GPS mới và rõ vị trí trước khi thao tác.",
    };
  if (passedPendingStop(next, position, policy.activeProximityMeters)) {
    const stop =
      next.type === "REST"
        ? "điểm dừng"
        : next.type === "PICKUP"
          ? "điểm đón"
          : "điểm trả";
    return {
      ...result,
      actionBlockedReason: `Xe đã đi qua ${stop} chưa xử lý. Hãy quay lại khi an toàn để xác nhận.`,
    };
  }
  if (
    Math.abs(position.routeMeters - next.routeMeters) >
      policy.activeProximityMeters ||
    distanceMeters(
      [position.longitude, position.latitude],
      [next.longitude, next.latitude],
    ) > policy.activeProximityMeters
  )
    return {
      ...result,
      actionBlockedReason: "Thao tác mở khi xe ở gần đúng điểm tiếp theo.",
    };
  if (next.type === "PICKUP")
    result.allowedActions = !next.arrivedAt
      ? ["ARRIVE_PICKUP"]
      : next.appointment && now >= new Date(next.appointment)
        ? ["BOARD", "ABSENCE"]
        : ["BOARD"];
  if (next.type === "DROPOFF") result.allowedActions = ["ALIGHT"];
  if (next.type === "REST") {
    if (next.waitSeconds === 0 && next.pendingPickup)
      result.actionBlockedReason = "Còn yêu cầu đón khách chờ duyệt tại điểm này.";
    else if (!next.restArrivedAt) result.allowedActions = ["ARRIVE_REST"];
    else if (next.restDepartureAt && now >= new Date(next.restDepartureAt))
      result.allowedActions = ["DEPART_REST"];
    else result.actionBlockedReason = "Đang dừng theo thời gian đã đăng.";
  }
  if (next.type === "DESTINATION") result.allowedActions = ["COMPLETE"];
  return result;
}
