import { estimateMilestones } from "./active-trip-eta.engine";
it("waits for earlier pickup appointments once and includes a scheduled rest", () => {
  const at = new Date("2026-10-23T03:00:00Z");
  const result = estimateMilestones(
    0,
    at,
    [
      {
        routeMeters: 0,
        type: "PICKUP",
        appointment: new Date("2026-10-23T03:10:00Z"),
      },
      { routeMeters: 100, type: "REST", waitSeconds: 120 },
      { routeMeters: 200, type: "PICKUP" },
    ],
    [{ distanceMeters: 200, durationSeconds: 200 }],
  );
  expect(result[0].eta.toISOString()).toBe("2026-10-23T03:00:00.000Z");
  expect(result[2].eta.toISOString()).toBe("2026-10-23T03:15:20.000Z");
});

it("retains an unfinished rest slightly behind fresh GPS without adding its wait twice", () => {
  const result = estimateMilestones(
    1030,
    new Date("2030-01-01T03:00:00Z"),
    [
      { type: "REST", routeMeters: 1000, waitSeconds: 480 },
      { type: "PICKUP", routeMeters: 2000 },
    ],
    [{ distanceMeters: 2000, durationSeconds: 2000 }],
  );
  expect(result.map((p) => p.type)).toEqual(["REST", "PICKUP"]);
  expect(result[1].eta.toISOString()).toBe("2030-01-01T03:24:10.000Z");
});
it("keeps an unresolved early pickup appointment when GPS is just past the pin", () => {
  const result = estimateMilestones(
    1030,
    new Date("2030-01-01T03:00:00Z"),
    [
      {
        type: "PICKUP",
        routeMeters: 1000,
        appointment: new Date("2030-01-01T03:10:00Z"),
      },
      { type: "PICKUP", routeMeters: 2000 },
    ],
    [{ distanceMeters: 2000, durationSeconds: 2000 }],
  );
  expect(result[1].eta.toISOString()).toBe("2030-01-01T03:26:10.000Z");
});
