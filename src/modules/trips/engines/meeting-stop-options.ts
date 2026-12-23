import { MATCHING } from "../../../core/route-matching.config";

type Point = {
  plannedAt: Date;
  distanceMeters: number;
  sequenceOrder: number;
  stopId?: string;
};
type Choice = {
  pair: { pickup: Point; dropoff: Point };
  pickupWalk?: { seconds: number } | null;
  score: number;
};
export function compareStops(
  a: Choice,
  b: Choice,
  now: number,
  requested?: number,
) {
  function reach(c: Choice) {
    const duration =
      c.pickupWalk?.seconds ??
      (c.pair.pickup.distanceMeters < MATCHING.searchAccessThresholdMeters
        ? 0
        : null);
    return duration === null
      ? 1
      : now + duration * 1000 <= c.pair.pickup.plannedAt.getTime()
        ? 0
        : 2;
  }
  const offset = (c: Choice) =>
    requested === undefined
      ? 0
      : Math.abs(c.pair.pickup.plannedAt.getTime() - requested);
  const distance = (c: Choice) =>
    c.pair.pickup.distanceMeters + c.pair.dropoff.distanceMeters;
  return (
    reach(a) - reach(b) ||
    offset(a) - offset(b) ||
    a.score - b.score ||
    (!Number.isFinite(a.score) ? distance(a) - distance(b) : 0) ||
    a.pair.pickup.sequenceOrder - b.pair.pickup.sequenceOrder ||
    a.pair.dropoff.sequenceOrder - b.pair.dropoff.sequenceOrder ||
    String(a.pair.pickup.stopId).localeCompare(String(b.pair.pickup.stopId)) ||
    String(a.pair.dropoff.stopId).localeCompare(String(b.pair.dropoff.stopId))
  );
}
