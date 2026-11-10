import { TripChangeAuditService } from "./trip-change-audit.service";
import { UserRole } from "../../../users/enums/user-role.enum";
test("denies non-admin before querying change or batch history", async () => {
  const db = { query: jest.fn() };
  const service = new TripChangeAuditService(db as never);
  await expect(service.changes(UserRole.USER, {})).rejects.toThrow();
  await expect(service.batches(UserRole.USER, {})).rejects.toThrow();
  expect(db.query).not.toHaveBeenCalled();
});

test("restricts template change history to admins and returns persisted before/after revisions", async () => {
  const prepared = {
    input: {
      origin: { stopName: "A" },
      destination: { stopName: "B" },
      departureTime: "2026-11-05T01:00:00Z",
      waypoints: [],
    },
    route: { polyline: "saved" },
    settings: { maxStopWaitMinutes: 30, maxWaypointDistanceMeters: 1000 },
  };
  const db = {
    query: jest
      .fn()
      .mockResolvedValue([
        {
          id: "00000000-0000-4000-8000-000000000001",
          createdAt: new Date("2026-11-04T01:00:00Z"),
          beforeValues: { version: 1, weekdays: [1], prepared },
          afterValues: { version: 2, weekdays: [3], prepared },
        },
      ]),
  };
  const service = new TripChangeAuditService(db as never);
  await expect(service.templateChanges(UserRole.USER, {})).rejects.toThrow();
  expect(db.query).not.toHaveBeenCalled();
  const result = await service.templateChanges(UserRole.ADMIN, {});
  expect(result.items[0].before).toMatchObject({
    version: 1,
    weekdays: [1],
    routePolyline: "saved",
  });
  expect(result.items[0].after).toMatchObject({ version: 2, weekdays: [3] });
  expect(result.items[0].after.trip.departureTime).toBeInstanceOf(Date);
});
test("rejects malformed cursors before running SQL", async () => {
  const db = { query: jest.fn() };
  const service = new TripChangeAuditService(db as never);
  await expect(
    service.changes(UserRole.ADMIN, { after: "bad" }),
  ).rejects.toThrow();
  expect(db.query).not.toHaveBeenCalled();
});
it("hydrates JSON schedule timestamps to GraphQL Date values", async () => {
  const db = {
    query: jest.fn(async () => [
      {
        id: "00000000-0000-4000-8000-000000000001",
        createdAt: new Date("2026-11-04T01:00:00Z"),
        previousDepartureTime: "2026-11-05T01:00:00Z",
        currentDepartureTime: "2026-11-05T01:20:00Z",
        originalDepartureTime: "2026-11-05T01:00:00Z",
      },
    ]),
  };
  const result = await new TripChangeAuditService(db as never).changes(
    UserRole.ADMIN,
    {},
  );
  expect(result.items[0].previousDepartureTime).toBeInstanceOf(Date);
  expect(result.items[0].currentDepartureTime).toBeInstanceOf(Date);
  expect(result.items[0].originalDepartureTime).toBeInstanceOf(Date);
});
