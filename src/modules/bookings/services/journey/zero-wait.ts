import type { EntityManager } from "typeorm";
type Milestone = {
  id: string;
  type: string;
  routeMeters: number;
  waitSeconds?: number;
  pendingPickup?: boolean;
  restArrivedAt?: Date;
};

// Called with the trip locked, before writing the last passenger event.
export function finalZeroWait(points: Milestone[], target: Milestone) {
  const remaining = points.filter((point) => point.id !== target.id);
  const stop = remaining[0];
  if (
    stop?.type === "REST" &&
    stop.waitSeconds === 0 &&
    !stop.pendingPickup &&
    stop.routeMeters === target.routeMeters &&
    !remaining.some(
      (p) =>
        p.routeMeters === stop.routeMeters &&
        (p.type === "PICKUP" || p.type === "DROPOFF"),
    )
  )
    return stop;
}

// The caller has verified driver ownership, route order and proximity.
export async function passZeroWait(
  m: EntityManager,
  tripId: string,
  actor: string,
  stop: Milestone,
  at: Date,
) {
  if (stop.waitSeconds !== 0 || stop.pendingPickup) return;
  for (const type of stop.restArrivedAt
    ? ["REST_DEPART"]
    : ["REST_ARRIVE", "REST_DEPART"]) {
    await m.query(
      "INSERT INTO trip_operation_events(trip_id,stop_id,event_type,occurred_at,created_by) VALUES($1,$2,$3,$4,$5)",
      [tripId, stop.id, type, at, actor],
    );
  }
}
