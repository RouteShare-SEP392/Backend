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

it.each([
  ["PICKUP", "điểm đón", "ARRIVE_PICKUP"],
  ["REST", "điểm dừng", "ARRIVE_REST"],
])(
  "requires a nearby confirmation at %s and warns if the driver passes it",
  (type, label, action) => {
    const stop = { ...next, type, routeMeters: 300, arrivedAt: undefined };
    const before = journeyActionPolicy(stop, point, policy, now);
    expect(before.allowedActions).toEqual([]);
    expect(before.actionBlockedReason).not.toContain("đã đi qua");
    const atStop = journeyActionPolicy(
      stop,
      { ...point, routeMeters: 300 },
      policy,
      now,
    );
    expect(atStop.allowedActions).toEqual([action]);
    const passed = journeyActionPolicy(
      stop,
      { ...point, routeMeters: 451 },
      policy,
      now,
    );
    expect(passed.nextMilestoneId).toBe(stop.id);
    expect(passed.allowedActions).toEqual([]);
    expect(passed.actionBlockedReason).toContain(`đã đi qua ${label}`);
  },
);

it("only enables continuing after arrival and the full scheduled rest", () => {
  const departure = new Date(now.getTime() + 60000);
  const rest = {
    ...next,
    type: "REST",
    restArrivedAt: now,
    restDepartureAt: departure,
  };
  expect(journeyActionPolicy(rest, point, policy, now).allowedActions).toEqual(
    [],
  );
  expect(
    journeyActionPolicy(
      rest,
      { ...point, sampledAt: departure },
      policy,
      departure,
    ).allowedActions,
  ).toEqual(["DEPART_REST"]);
});

it("does not pass a zero-wait stop with an unresolved pickup request",()=>{
 const rest={...next,type:"REST",pendingPickup:true,waitSeconds:0};
 expect(journeyActionPolicy(rest,point,policy,now).allowedActions).toEqual([]);
 expect(journeyActionPolicy({...rest,pendingPickup:false},point,policy,now).allowedActions).toEqual(["ARRIVE_REST"]);
});
