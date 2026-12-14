import { buildTripSchedule } from "./trip-schedule.engine";
const start = new Date("2026-10-12T01:00:00.000Z");
const at = (minutes: number) => new Date(start.getTime() + minutes * 60000);
it("computes all arrival times from preceding departures, not even ratios", () => {
  const schedule = buildTripSchedule(
    start,
    [1800, 2400, 600],
    [at(45), at(100)],
    30,
  );
  expect(
    schedule.stops.map((s) => [
      s.plannedArrivalTime.getTime(),
      s.plannedDepartureTime.getTime(),
    ]),
  ).toEqual([
    [at(0).getTime(), at(0).getTime()],
    [at(30).getTime(), at(45).getTime()],
    [at(85).getTime(), at(100).getTime()],
    [at(110).getTime(), at(110).getTime()],
  ]);
  expect(schedule.estimatedArrivalTime).toEqual(at(110));
  expect(schedule.totalDurationMinutes).toBe(110);
});
it("accepts an exact limit and preserves seconds for immediate departure", () => {
  expect(
    buildTripSchedule(
      start,
      [61, 60],
      [new Date(start.getTime() + 61000 + 30 * 60000)],
      30,
    ).totalDurationMinutes,
  ).toBe(33);
  expect(
    buildTripSchedule(start, [61, 60], [undefined], 30).stops[1]
      .plannedDepartureTime,
  ).toEqual(new Date(start.getTime() + 61000));
});
it.each([-1, 30 * 60000 + 1])(
  "rejects departure outside bounds by %sms",
  (delta) => {
    expect(() =>
      buildTripSchedule(
        start,
        [1800, 2400],
        [new Date(at(30).getTime() + delta)],
        30,
      ),
    ).toThrow();
  },
);
it("rolls over midnight/year with full timestamps", () => {
  const schedule = buildTripSchedule(
    new Date("2026-12-31T16:50:00Z"),
    [1200, 1800],
    [new Date("2026-12-31T17:20:00Z")],
    30,
  );
  expect(schedule.estimatedArrivalTime.toISOString()).toBe(
    "2026-12-31T17:50:00.000Z",
  );
});
it.each([NaN, 0, -1, Infinity])(
  "rejects invalid leg duration %s",
  (duration) => {
    expect(() => buildTripSchedule(start, [duration], [], 30)).toThrow();
  },
);
it.each([0, 1441, 1.5])("rejects invalid configured limit %s", (limit) => {
  expect(() => buildTripSchedule(start, [60], [], limit)).toThrow();
});
it.each([1, 1440])("accepts boundary configured limit %s", (limit) => {
  expect(buildTripSchedule(start, [60], [], limit).totalDurationMinutes).toBe(1);
});
it("rejects invalid dates, null departures and inconsistent leg counts", () => {
  expect(() => buildTripSchedule(new Date("bad"), [60], [], 30)).toThrow();
  expect(() =>
    buildTripSchedule(start, [60, 60], [new Date("bad")], 30),
  ).toThrow();
  expect(() =>
    buildTripSchedule(start, [60, 60], [null as never], 30),
  ).toThrow();
  expect(() => buildTripSchedule(start, [60, 60], [], 30)).toThrow();
});
