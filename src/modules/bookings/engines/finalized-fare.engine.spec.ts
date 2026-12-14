import { allocateIntervalCents, formatPayableVnd } from "./finalized-fare.engine";
import { applyFarePolicy } from "./journey-fare.engine";

it("rounds the payable after fees and discounts and reconciles driver earnings", () => {
  expect(applyFarePolicy("9000.00", "15", "10", true)).toEqual({
    baseAmount: "9000.00",
    discountAmount: "1485.00",
    totalAmount: "8400.00",
    platformFee: "900.00",
    driverEarnings: "7500.00",
  });
  expect(applyFarePolicy("9000.00", "15", "10").totalAmount).toBe("8415.00");
  expect(formatPayableVnd("15749.99")).toBe("15.750 đ");
  expect(formatPayableVnd("15750.00")).toBe("15.750 đ");
  expect(formatPayableVnd("0.00")).toBe("0 đ");
});
it("conserves interval money with booked-seat weights including rounding", () => {
  expect(
    allocateIntervalCents("10.01", [
      { id: "a", seats: 2 },
      { id: "b", seats: 1 },
    ]),
  ).toEqual([
    { id: "a", cents: 667n },
    { id: "b", cents: 334n },
  ]);
  expect(allocateIntervalCents("10.01", [])).toEqual([]);
});
it("does not accept invalid money or seat counts", () => {
  expect(() => allocateIntervalCents("-1", [{ id: "a", seats: 1 }])).toThrow();
  expect(() => allocateIntervalCents("1", [{ id: "a", seats: 0 }])).toThrow();
  expect(() => allocateIntervalCents("10.00", [{ id: "a", seats: 1 }, { id: "a", seats: 1 }])).toThrow();
});
