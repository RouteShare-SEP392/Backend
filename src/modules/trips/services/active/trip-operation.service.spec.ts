import { TripOperationService } from "./trip-operation.service";
import { TripStatus } from "../../enums/trip-status.enum";
beforeEach(() => {
  jest.replaceProperty(process, "env", { ...process.env, NODE_ENV: "production" });
});
afterEach(() => jest.restoreAllMocks());

function setup(now = "2026-10-23T02:45:00Z") {
  const trip = {
    id: "trip",
    driverId: "driver",
    status: TripStatus.PUBLISHED,
    departureTime: new Date("2026-10-23T03:00:00Z"),
  };
  const manager = {
    getRepository: () => ({
      findOne: async () => trip,
      save: async (v: unknown) => v,
    }),
    query: jest.fn(async (sql: string) =>
      sql.includes('recurring_trip_enrollment_occurrences')?[]:
      (sql.includes("clock_timestamp") && !sql.includes("recurring_trip_enrollment_occurrences"))
        ? [{ now }]
        : [{ bookingId: "booking", passengerId: "passenger" }],
    ),
  };
  let committed = false;
  const db = {
    transaction: async (fn: (m: unknown) => Promise<unknown>) => {
      const r = await fn(manager);
      committed = true;
      return r;
    },
  };
  const delivery = {
    persist: jest.fn(async () => [{ id: "n" }]),
    enqueueCreated: jest.fn(async () => {
      expect(committed).toBe(true);
    }),
  };
  const updates = { notify: jest.fn(() => { expect(committed).toBe(true); }) };
  return {
    updates,
    trip,
    manager,
    delivery,
    service: new TripOperationService(
      db as never,
      delivery as never,
      { getAppSettings: async () => ({ chatMessageRetentionDays: 30 }) } as never,
      updates as never,
    ),
  };
}
it("starts at the lower boundary and persists notices before push", async () => {
  const c = setup();
  await c.service.start("driver", "trip");
  expect(c.trip.status).toBe("IN_PROGRESS");
  expect(c.delivery.persist).toHaveBeenCalledWith(
    c.manager,
    expect.objectContaining({
      messages: expect.arrayContaining([
        expect.objectContaining({ recipientId: "driver" }),
        expect.objectContaining({ recipientId: "passenger" }),
      ]),
    }),
  );
  await c.service.start("driver", "trip");
  expect(c.delivery.persist).toHaveBeenCalledTimes(1);
  expect(c.updates.notify).toHaveBeenCalledTimes(1);
  expect(c.updates.notify).toHaveBeenCalledWith("booking");
  const milestones = c.manager.query.mock.calls.filter(([sql]) =>
    sql.includes("'TRIP_STARTED'"),
  );
  expect(milestones).toEqual([
    [expect.stringContaining('b.status ='), ['trip', new Date('2026-10-23T02:45:00Z'), 30]],
  ]);
});
it.each(["2026-10-23T02:44:59Z", "2026-10-23T03:15:00Z"])(
  "rejects outside start window %s",
  async (now) => {
    const c = setup(now);
    await expect(c.service.start("driver", "trip")).rejects.toThrow();
    expect(c.delivery.persist).not.toHaveBeenCalled();
  },
);
it("does not start for another user or a closed trip", async () => {
  const c = setup();
  await expect(c.service.start("stranger", "trip")).rejects.toThrow();
  c.trip.status = TripStatus.CANCELLED;
  await expect(c.service.start("driver", "trip")).rejects.toThrow();
});
it("starts successfully at upper inclusive boundary 15m - 1s after departure", async () => {
  const c = setup("2026-10-23T03:14:59Z");
  await c.service.start("driver", "trip");
  expect(c.trip.status).toBe("IN_PROGRESS");
});
