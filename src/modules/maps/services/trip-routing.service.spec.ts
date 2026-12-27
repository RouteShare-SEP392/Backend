import { RoutingService } from "./routing.service";
import { encodePolyline } from "../utils/polyline";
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
  const computeOrderedLegs = jest
    .fn()
    .mockResolvedValue(
      [a, b].map((from, sequenceOrder) => ({
        ...leg(from, [b, c][sequenceOrder]),
        sequenceOrder,
      })),
    );
  const service = new TripRoutingService({ computeOrderedLegs } as never);
  const result = await service.computeTripRoute(a, c, [b]);
  expect(computeOrderedLegs).toHaveBeenCalledWith([a, b, c]);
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
    computeOrderedLegs: jest.fn().mockRejectedValueOnce(new Error("provider")),
  } as never);
  await expect(service.computeTripRoute(a, c, [b])).rejects.toThrow();
});
it("preserves return visits rather than deleting repeated nonadjacent points", async () => {
  const service = new TripRoutingService({
    computeOrderedLegs: jest.fn(async () => [leg(a, b), leg(b, a), leg(a, c)]),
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

describe("Goong ordered directions", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });
  function setup() {
    const cache = new Map<string, unknown>();
    const redis = {
      getJson: jest.fn((key: string) => cache.get(key)),
      setJson: jest.fn((key: string, value: unknown) => cache.set(key, value)),
    };
    const service = new TripRoutingService(
      new RoutingService({ get: () => "test" } as never, redis as never),
    );
    const request = jest
      .spyOn(global, "fetch")
      .mockImplementation(async (url) => {
        const query = new URL(String(url)).searchParams;
        const points = [
          query.get("origin")!,
          ...query.get("destination")!.split(";"),
        ].map((pair) => {
          const [latitude, longitude] = pair.split(",").map(Number);
          return { latitude, longitude };
        });
        return Response.json({
          routes: [
            {
              legs: points.slice(1).map((end, i) => ({
                distance: { value: 1001 },
                duration: { value: 125 },
                steps: [
                  { polyline: { points: encodePolyline([points[i], end]) } },
                ],
              })),
            },
          ],
        });
      });
    return { service, request, redis };
  }
  it("routes five stops once, reuses the preview and distinguishes manual order", async () => {
    const { service, request, redis } = setup();
    const stops = [b, a, c, b, a];
    const route = await service.computeTripRoute(a, c, stops);
    expect(route.points).toEqual([a, ...stops, c]);
    expect(route.legs.map((l) => l.sequenceOrder)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(route.durationSeconds).toBe(750);
    expect(route.distanceMeters).toBe(6006);
    expect(redis.setJson).toHaveBeenCalledWith(
      expect.any(String),
      route.legs,
      86400,
    );
    expect(await service.computeTripRoute(a, c, stops)).toEqual(route);
    expect(request).toHaveBeenCalledTimes(1);
    await service.computeTripRoute(a, c, [c, a, b, c, a]);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it.each([
    [],
    [{}, {}],
    [{ distance: { value: 1 }, duration: { value: 1 }, steps: [] }, {}],
  ])(
    "rejects incomplete routes without caching or retrying %j",
    async (...legs) => {
      const { service, request, redis } = setup();
      request.mockResolvedValueOnce(Response.json({ routes: [{ legs }] }));
      await expect(service.computeTripRoute(a, c, [b])).rejects.toThrow(
        "lộ trình",
      );
      expect(redis.setJson).not.toHaveBeenCalled();
      expect(request).toHaveBeenCalledTimes(1);
    },
  );
});
