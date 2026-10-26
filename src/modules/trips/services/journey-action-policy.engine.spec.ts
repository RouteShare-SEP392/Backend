import { journeyActionPolicy } from "./journey-action-policy.engine";
import { ActiveMilestone } from "../dto/active-trip.dto";
import { RouteProgress } from "./route-progress.engine";
const now = new Date("2026-10-25T10:00:00Z");
const point = {
  quality: "USABLE",
  routeMeters: 100,
  latitude: 10,
  longitude: 106,
  accuracyMeters: 5,
  sampledAt: now,
} as RouteProgress;
const policy = {
  activeProximityMeters: 150,
  activeGpsMaxAgeSeconds: 30,
  activeGpsFutureSkewSeconds: 5,
  activeGpsAccuracyMeters: 50,
  activeOffRouteMeters: 100,
};
const next = {
  id: "b:pick",
  type: "PICKUP",
  routeMeters: 100,
  latitude: 10,
  longitude: 106,
  arrivedAt: now,
  appointment: new Date(now.getTime() + 60000),
} as ActiveMilestone;
it("allows voluntary early boarding but absence only at the immutable appointment", () => {
  expect(journeyActionPolicy(next, point, policy, now).allowedActions).toEqual([
    "BOARD",
  ]);
  const later = new Date(now.getTime() + 60000);
  expect(
    journeyActionPolicy(next, { ...point, sampledAt: later }, policy, later)
      .allowedActions,
  ).toEqual(["BOARD", "ABSENCE"]);
});
it("blocks stale, inaccurate or wrong-occurrence GPS", () => {
  expect(
    journeyActionPolicy(next, point, policy, new Date(now.getTime() + 31000))
      .allowedActions,
  ).toEqual([]);
  expect(
    journeyActionPolicy(next, { ...point, accuracyMeters: 100 }, policy, now)
      .allowedActions,
  ).toEqual([]);
  expect(
    journeyActionPolicy(next, { ...point, routeMeters: 1000 }, policy, now)
      .allowedActions,
  ).toEqual([]);
});
