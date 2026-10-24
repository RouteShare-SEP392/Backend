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
