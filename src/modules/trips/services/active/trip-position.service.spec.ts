import { TripPositionService } from "./trip-position.service";
it("denies a stranger before reading or publishing GPS", async () => {
  const manager = { query: async () => [] };
  const redis = { getJsonStrict: jest.fn(), setJsonStrict: jest.fn() };
  const db = {
    transaction: async (fn: (m: unknown) => unknown) => fn(manager),
  };
  const service = new TripPositionService(
    db as never,
    redis as never,
    {} as never,
    {} as never,
    {} as never,
  );
  await expect(
    service.publish("stranger", "trip", {
      latitude: 10,
      longitude: 106,
      accuracyMeters: 10,
      sampledAt: new Date().toISOString(),
      sampleSequence: 1,
    }),
  ).rejects.toThrow();
  expect(redis.setJsonStrict).not.toHaveBeenCalled();
});

import { resolveSettings } from "../../../settings/settings.registry";
const fixed = Date.parse("2026-10-23T03:00:00Z");
function fixture() {
  const old = {
    quality: "USABLE",
    routeMeters: 350,
    routeLegId: "leg",
    fraction: 0.35,
    latitude: 10,
    longitude: 106.0035,
    accuracyMeters: 10,
    sampledAt: new Date(fixed - 10000).toISOString(),
    receivedAt: new Date(fixed - 10000).toISOString(),
    sampleSequence: 1,
  };
  const pending = {
    id: "b",
    passenger_id: "passenger",
    pickup_trip_leg_id: "leg",
    pickup_fraction: ".1",
    pickup_label: "A",
    dropoff_label: "B",
    planned_pickup_time: new Date(fixed + 600000),
    seats_booked: 1,
    transition_version: 1,
  };
  const manager = {
    query: jest.fn(async (sql: string) =>
      sql.includes("FROM trips")
        ? [{ id: "trip", driver_id: "driver", status: "IN_PROGRESS" }]
        : sql.includes("clock_timestamp")
          ? [{ now: new Date(fixed) }]
          : sql.includes("FOR UPDATE OF b")
            ? [pending]
            : [],
    ),
  };
  const redis = {
    getJsonStrict: jest.fn(async () => old),
    setJsonStrict: jest.fn(),
  };
  let committed = false;
  const db = {
    transaction: async (fn: (m: unknown) => Promise<unknown>) => {
      const r = await fn(manager);
      committed = true;
      return r;
    },
  };
  const itinerary = {
    legs: async () => [
      {
        id: "leg",
        sequence: 0,
        distanceMeters: 1100,
        durationSeconds: 100,
        coordinates: [
          [106, 10],
          [106.01, 10],
        ],
      },
    ],
    milestones: async () => [],
  };
  const delivery = {
    persist: jest.fn(async () => [{ id: "n" }]),
    enqueueCreated: jest.fn(async () => expect(committed).toBe(true)),
  };
  const service = new TripPositionService(
    db as never,
    redis as never,
    { getAppSettings: async () => resolveSettings([]) } as never,
    itinerary as never,
    delivery as never,
  );
  return { manager, redis, delivery, service };
}
it("closes a pending passed pickup and persists both-party notices before push", async () => {
  const c = fixture();
  await c.service.publish("driver", "trip", {
    latitude: 10,
    longitude: 106.005,
    accuracyMeters: 10,
    sampledAt: new Date(fixed).toISOString(),
    sampleSequence: 2,
  });
  expect(c.manager.query).toHaveBeenCalledWith(
    expect.stringContaining("UPDATE bookings SET status"),
    ["b", "REJECTED", "PICKUP_PASSED"],
  );
  expect(c.delivery.persist).toHaveBeenCalledWith(
    c.manager,
    expect.objectContaining({
      messages: expect.arrayContaining([
        expect.objectContaining({ recipientId: "passenger" }),
        expect.objectContaining({ recipientId: "driver" }),
      ]),
    }),
  );
  expect(c.delivery.enqueueCreated).toHaveBeenCalledTimes(1);
});
it("does not terminate a pending request from an inaccurate GPS fix", async () => {
  const c = fixture();
  await c.service.publish("driver", "trip", {
    latitude: 10,
    longitude: 106.005,
    accuracyMeters: 500,
    sampledAt: new Date(fixed).toISOString(),
    sampleSequence: 2,
  });
  expect(c.delivery.persist).not.toHaveBeenCalled();
});
it("fails closed on Redis loss and never pushes a rollback", async () => {
  const c = fixture();
  c.redis.getJsonStrict.mockRejectedValue(new Error("offline"));
  await expect(
    c.service.publish("driver", "trip", {
      latitude: 10,
      longitude: 106,
      accuracyMeters: 10,
      sampledAt: new Date(fixed).toISOString(),
      sampleSequence: 2,
    }),
  ).rejects.toThrow();
  expect(c.delivery.enqueueCreated).not.toHaveBeenCalled();
});
