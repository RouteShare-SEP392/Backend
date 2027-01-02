import { validateSlotTimes } from "./recurring-slots";

const policy = { scheduleConflictBufferMinutes: 30, maxRecurringTimeSlotsPerDay: 2 };
const check = (times: string[], days = [1], duration = 120 * 60000) =>
  validateSlotTimes(days, times, duration, policy);

it("accepts exactly the configured break and sorts times", () => {
  expect(check(["09:30", "07:00"])).toEqual(["07:00", "09:30"]);
  expect(() => check(["07:00", "09:29"])).toThrow();
  expect(() => check(["07:00", "09:30"], [1], 7200001)).toThrow();
});
it("checks across the weekly boundary only on scheduled days", () => {
  expect(() => check(["23:00", "01:29"], [6, 0])).toThrow();
  expect(check(["23:00", "01:30"], [6, 0])).toHaveLength(2);
  expect(check(["23:00", "01:29"], [6, 1])).toHaveLength(2);
});
it("rejects invalid times, duplicates and excess slots", () => {
  for (const times of [[], ["24:00"], ["07:00","07:00"], ["01:00","05:00","10:00"]])
    expect(() => check(times)).toThrow();
});
