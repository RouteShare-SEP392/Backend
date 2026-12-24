import { compareStops } from "./meeting-stop-options";
const now = Date.parse("2026-12-23T07:26:00+07:00");
function choice(minutes: number, seconds?: number) {
  const point = {
    plannedAt: new Date(now + minutes * 60000),
    distanceMeters: 500,
    sequenceOrder: minutes,
  };
  return {
    pair: { pickup: point, dropoff: point, tripId: "t" },
    score: 1000,
    pickupWalk: seconds === undefined ? undefined : { seconds },
  };
}
it("prefers reachable stops over unknown and late stops", () => {
  const late = choice(4, 420),
    ok = choice(12, 420),
    unknown = choice(5);
  expect(
    [late, ok, unknown].sort((a, b) => compareStops(a, b, now, now)),
  ).toEqual([ok, unknown, late]);
  expect(compareStops(choice(4, 240), unknown, now, now)).toBeLessThan(0);
});
