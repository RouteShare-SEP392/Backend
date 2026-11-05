import { recurringDates, rebasePreparedTrip } from "./recurring-trip.engine";

describe("recurring calendar and saved itinerary", () => {
  it("selects one nearest occurrence per weekday in Vietnam", () => {
    expect(
      recurringDates(
        [1, 3, 5],
        "08:00",
        15,
        Date.parse("2026-11-04T17:01:00Z"),
      ),
    ).toEqual(["2026-11-06", "2026-11-09", "2026-11-11"]);
    expect(
      recurringDates(
        [0, 1, 2, 3, 4, 5, 6],
        "08:00",
        15,
        Date.parse("2026-11-04T16:59:00Z"),
      ),
    ).toHaveLength(7);
  });
  it("uses today only when the shared time meets the configured lead, never both Thursdays", () => {
    const now = Date.parse("2026-11-05T10:00:00Z");
    expect(recurringDates([2, 4, 6], "17:30", 15, now)).toEqual([
      "2026-11-05",
      "2026-11-07",
      "2026-11-10",
    ]);
    expect(recurringDates([2, 4, 6], "16:30", 15, now)).toEqual([
      "2026-11-07",
      "2026-11-10",
      "2026-11-12",
    ]);
    expect(recurringDates([4], "17:15", 15, now)).toEqual(["2026-11-05"]);
    expect(recurringDates([4], "17:15", 16, now)).toEqual(["2026-11-12"]);
  });
  it("rebases serialized itinerary without changing geometry, waits or original draft", () => {
    const saved: any = {
      ownerId: "d",
      input: {
        departureTime: "2026-11-04T01:00:00Z",
        waypoints: [{ plannedDepartureTime: "2026-11-04T01:20:00Z" }],
      },
      route: { legs: [{ durationSeconds: 600 }] },
      departureDate: "2026-11-04T01:00:00Z",
      arrivalDate: "2026-11-04T01:30:00Z",
      schedule: {
        totalDurationMinutes: 30,
        estimatedArrivalTime: "2026-11-04T01:30:00Z",
        stops: [
          {
            plannedArrivalTime: "2026-11-04T01:10:00Z",
            plannedDepartureTime: "2026-11-04T01:20:00Z",
          },
        ],
      },
    };
    const result = rebasePreparedTrip(saved, new Date("2026-11-06T01:00:00Z"));
    expect(result.arrivalDate.toISOString()).toBe("2026-11-06T01:30:00.000Z");
    expect(
      result.schedule.stops[0].plannedDepartureTime.getTime() -
        result.schedule.stops[0].plannedArrivalTime.getTime(),
    ).toBe(600000);
    expect(result.route).toEqual(saved.route);
    expect(saved.departureDate).toBe("2026-11-04T01:00:00Z");
  });
});
