import { assertTripHorizon, tripHorizon } from "./trip-horizon";

const now = Date.parse("2026-10-17T16:30:00Z");
it("allows today through the end of today plus seven in Vietnam, not a rolling 168 hours", () => {
  expect(tripHorizon(now)).toEqual({
    start: Date.parse("2026-10-16T17:00:00Z"),
    end: Date.parse("2026-10-24T17:00:00Z"),
  });
  expect(() =>
    assertTripHorizon(new Date("2026-10-24T16:59:59.999Z"), now),
  ).not.toThrow();
  expect(() =>
    assertTripHorizon(new Date("2026-10-24T17:00:00Z"), now),
  ).toThrow("7 ngày");
  expect(() =>
    assertTripHorizon(new Date("2026-10-16T16:59:59Z"), now),
  ).toThrow("7 ngày");
});
