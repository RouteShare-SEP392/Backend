import { allocateIntervalCents } from "./finalized-fare.engine";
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
});
