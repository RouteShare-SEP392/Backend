import { BadRequestException } from "@nestjs/common";
import { classifyTripChange } from "./trip-change.engine";
test("uses original departure cumulatively and includes exactly +/-30 minutes", () => {
  const original = new Date("2026-11-05T01:00:00Z");
  expect(
    classifyTripChange(original, new Date("2026-11-05T01:30:00Z"), 30, false),
  ).toBe("RETIME");
  expect(
    classifyTripChange(original, new Date("2026-11-05T00:30:00Z"), 30, false),
  ).toBe("RETIME");
  expect(
    classifyTripChange(original, new Date("2026-11-05T01:31:00Z"), 30, false),
  ).toBe("DRIVER_SCHEDULE_CHANGED");
  expect(classifyTripChange(original, original, 30, true)).toBe(
    "DRIVER_ROUTE_CHANGED",
  );
  expect(() =>
    classifyTripChange(original, new Date("invalid"), 30, false),
  ).toThrow(BadRequestException);
});
