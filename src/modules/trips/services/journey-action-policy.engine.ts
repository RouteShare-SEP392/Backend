import { ActiveMilestone } from "../dto/active-trip.dto";
import {
  distanceMeters,
  GpsPolicy,
  isUsable,
  RouteProgress,
} from "./route-progress.engine";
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
    if (!next.restArrivedAt) result.allowedActions = ["ARRIVE_REST"];
    else if (next.restDepartureAt && now >= new Date(next.restDepartureAt))
      result.allowedActions = ["DEPART_REST"];
    else result.actionBlockedReason = "Đang nghỉ theo thời gian đã đăng.";
  }
  if (next.type === "DESTINATION") result.allowedActions = ["COMPLETE"];
  return result;
}
