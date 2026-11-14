import { discountedEstimate, effectiveRepeatPassengerRate } from "./repeat-passenger-discount.engine";

it.each([
  [30, 20, "10.00", 20],
  [30, 30, "75.00", 25],
  [30, 30, "77.01", 20],
  [30, 30, "95.01", 0],
  [0, 30, "10.00", 0],
])("limits saved rate %s with cap %s and trip fee %s", (saved, cap, fee, expected) => {
  expect(effectiveRepeatPassengerRate(saved, cap, fee)).toBe(expected);
});

it("rounds the discount on the full booking share to cents", () => {
  expect(discountedEstimate("100.10", 15, "0")).toBe("100.00");
  expect(discountedEstimate("17400.00", 10, "10")).toBe("17200.00");
  expect(discountedEstimate("120000.00", 15, "10")).toBe("112200.00");
});
