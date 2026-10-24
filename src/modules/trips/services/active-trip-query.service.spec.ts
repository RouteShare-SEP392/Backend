import { ActiveTripQueryService } from "./active-trip-query.service";
it("does not read Redis for pending, closed or unrelated passengers", async () => {
  const db = { query: jest.fn(async () => []) };
  const redis = { getJsonStrict: jest.fn() };
  const service = new ActiveTripQueryService(
    db as never,
    redis as never,
    {} as never,
    {} as never,
  );
  await expect(service.getView("stranger", "trip")).rejects.toThrow();
  expect(redis.getJsonStrict).not.toHaveBeenCalled();
});
it("returns no active rows for a caller without their own active trip", async () => {
  const service = new ActiveTripQueryService(
    { query: async () => [] } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  expect(await service.myActiveTrips("user")).toEqual([]);
});

it("filters passenger view to their segment and never includes other passenger identities", async () => {
  const db = {
    query: async () => [
      {
        id: "trip",
        driver_id: "driver",
        status: "IN_PROGRESS",
        booking_id: "mine",
      },
    ],
  };
  const m = (
    id: string,
    bookingId: string,
    routeMeters: number,
    type = "PICKUP",
  ) => ({
    id,
    bookingId,
    routeMeters,
    type,
    label: id,
    latitude: 10,
    longitude: 106,
    passengerName: "Private name",
  });
  const itinerary = {
    legs: async () => [],
    milestones: async () => [
      m("mine-p", "mine", 100),
      m("other", "other", 150),
      m("rest", "", 180, "REST"),
      m("mine-d", "mine", 200, "DROPOFF"),
      m("rest-after", "", 250, "REST"),
    ],
  };
  const service = new ActiveTripQueryService(
    db as never,
    { getJsonStrict: async () => null } as never,
    { getAppSettings: async () => ({ activeGpsMaxAgeSeconds: 30 }) } as never,
    itinerary as never,
  );
  const view = await service.getView("passenger", "trip", "mine");
  expect(view.milestones.map((m) => m.id)).toEqual([
    "mine-p",
    "rest",
    "mine-d",
  ]);
  expect(view.milestones.every((m) => !m.passengerName)).toBe(true);
  expect(view.pendingCount).toBe(0);
});
