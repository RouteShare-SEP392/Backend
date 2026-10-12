import { TripRoutingService } from "./trip-routing.service";
const a = { latitude: 10, longitude: 106 },
  b = { latitude: 11, longitude: 107 },
  c = { latitude: 12, longitude: 108 };
const leg = (from: typeof a, to: typeof a) => ({
  distanceMeters: 1001,
  distanceKm: 1,
  durationSeconds: 125,
  durationMinutes: 3,
  polyline: "",
  points: [from, to],
});
it("computes every ordered leg and aggregates without rounding per leg", async () => {
  const computeRoute = jest.fn(async (from, to) => leg(from, to));
  const service = new TripRoutingService({ computeRoute } as never);
  const result = await service.computeTripRoute(a, c, [b]);
  expect(computeRoute.mock.calls).toEqual([
    [a, b, true],
    [b, c, true],
  ]);
  expect(result.legs.map((l) => l.sequenceOrder)).toEqual([0, 1]);
  expect(result.distanceMeters).toBe(2002);
  expect(result.durationSeconds).toBe(250);
  expect(result.points).toEqual([a, b, c]);
  expect(result.polyline).not.toBe("");
});
it("rejects missing geometry instead of joining endpoints with a straight line", async () => {
  const service = new TripRoutingService({
    computeRoute: jest.fn().mockResolvedValue({ ...leg(a, b), points: [] }),
  } as never);
  await expect(service.computeTripRoute(a, b, [])).rejects.toThrow();
});
it("fails the whole route when any leg fails", async () => {
  const service = new TripRoutingService({
    computeRoute: jest
      .fn()
      .mockResolvedValueOnce(leg(a, b))
      .mockRejectedValueOnce(new Error("provider")),
  } as never);
  await expect(service.computeTripRoute(a, c, [b])).rejects.toThrow();
});
it("preserves return visits rather than deleting repeated nonadjacent points", async () => {
  const service = new TripRoutingService({
    computeRoute: jest.fn(async (from, to) => leg(from, to)),
  } as never);
  expect((await service.computeTripRoute(a, c, [b, a])).points).toEqual([
    a,
    b,
    a,
    c,
  ]);
});
it("rejects adjacent equal points and more than five rest stops", async () => {
  const computeRoute = jest.fn();
  const service = new TripRoutingService({ computeRoute } as never);
  await expect(service.computeTripRoute(a, b, [a])).rejects.toThrow();
  await expect(
    service.computeTripRoute(a, b, [b, c, b, c, b, c]),
  ).rejects.toThrow();
  expect(computeRoute).not.toHaveBeenCalled();
});
it("uses at most two concurrent calls and preserves order on late responses", async () => {
  let active = 0,
    max = 0;
  const computeRoute = jest.fn(async (from, to) => {
    active++;
    max = Math.max(max, active);
    await new Promise((r) => setTimeout(r, from === a ? 15 : 1));
    active--;
    return leg(from, to);
  });
  const service = new TripRoutingService({ computeRoute } as never);
  const result = await service.computeTripRoute(a, c, [b, a, b]);
  expect(max).toBeLessThanOrEqual(2);
  expect(result.legs.map((l) => l.points[0])).toEqual([a, b, a, b]);
});
