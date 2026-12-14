import { applyFarePolicy } from "./journey-fare.engine";
import { discountedEstimate, effectiveRepeatPassengerRate, estimateFareDetails } from "./repeat-passenger-discount.engine";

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
  expect(discountedEstimate("100.10", 15, "0")).toBe("85.00");
  expect(discountedEstimate("17400.00", 10, "10")).toBe("17226.00");
  expect(discountedEstimate("120000.00", 15, "10")).toBe("112200.00");
});

it.each([
  ["17400.00", 10, "17226.00", "1740.00", "1914.00", "0.00"],
  ["1000.00", 0, "1100.00", "100.00", "0.00", "0.00"],
  ["1050.00", 0, "1155.00", "105.00", "0.00", "0.00"],
  ["0.00", 0, "0.00", "0.00", "0.00", "0.00"],
])("explains the existing estimate for %s with discount %s", (base, rate, total, fee, discount, adjustment) => {
  expect(estimateFareDetails(base, rate, "10")).toEqual({
    originalEstimatedTotalAmount: discountedEstimate(base, 0, "10"),
    estimatedTotalAmount: total,
    repeatPassengerDiscountPercent: rate,
    estimatedFareDetails: {
      baseAmount: base, platformFee: fee, platformFeePercent: "10", discountAmount: discount, roundingAdjustment: adjustment,
    },
  });
});

it("adds the whole-VND line items to agree with the payable", () => {
  const result = estimateFareDetails("100.49", 0, "0.49");
  expect(result.estimatedFareDetails).toMatchObject({
    baseAmount: "100.00",
    platformFee: "0.00",
    roundingAdjustment: "0.00",
  });
  expect(result.estimatedTotalAmount).toBe("100.00");
});

it("clamps discount rate at 100% platform fee boundary and rejects fee rates above 100%", () => {
  expect(effectiveRepeatPassengerRate(30, 30, "100.00")).toBe(0);
  expect(() => applyFarePolicy("1000.00", "0", "100.01")).toThrow("Tỷ lệ phí không hợp lệ.");
});
