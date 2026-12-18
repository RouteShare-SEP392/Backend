import {
  allocateJourneyFare,
  applyFarePolicy,
} from "../engines/journey-fare.engine";
import type {
  JourneyFareInput,
  RoutePosition,
} from "../engines/journey-fare.types";

const point = (fraction: string, tripLegId = "leg"): RoutePosition => ({
  tripLegId,
  fraction,
});
const booking = (id: string, seats = 1) => ({
  id,
  seats,
  pickup: point("0"),
  dropoff: point("1"),
  discountPercent: "0",
});
const event = (
  bookingId: string,
  type: "BOARD" | "ALIGHT",
  fraction: string,
  order: number,
) => ({ bookingId, type, position: point(fraction), order });
function input(patch: Partial<JourneyFareInput> = {}): JourneyFareInput {
  return {
    targetBookingId: "x",
    mode: "NORMAL",
    exitPosition: point("1"),
    feePercent: "10",
    legs: [{ id: "leg", sequenceOrder: 0 }],
    intervals: [
      {
        id: "whole",
        tripLegId: "leg",
        startFraction: "0",
        endFraction: "1",
        amount: "100000",
      },
    ],
    bookings: [booking("x"), booking("y")],
    events: [
      event("x", "BOARD", "0", 1),
      event("y", "BOARD", "0", 2),
      event("x", "ALIGHT", "1", 3),
    ],
    coverage: [],
    ...patch,
  };
}

describe("journey fare allocation", () => {
  it("retains a completed passenger in historical occupancy", () => {
    expect(allocateJourneyFare(input()).baseAmount).toBe("50000.00");
    expect(
      allocateJourneyFare(input({ targetBookingId: "y" })).baseAmount,
    ).toBe("50000.00");
  });
  it("introduces new occupants only at their verified boarding position", () => {
    const result = allocateJourneyFare(
      input({
        intervals: [
          {
            id: "first",
            tripLegId: "leg",
            startFraction: "0",
            endFraction: "0.5",
            amount: "50000",
          },
          {
            id: "last",
            tripLegId: "leg",
            startFraction: "0.5",
            endFraction: "1",
            amount: "50000",
          },
        ],
        events: [event("x", "BOARD", "0", 1), event("y", "BOARD", "0.5", 2)],
      }),
    );
    expect(result.baseAmount).toBe("75000.00");
  });
  it("weights each actual party by its fixed seats and excludes approved-but-unboarded bookings", () => {
    expect(
      allocateJourneyFare(
        input({
          bookings: [booking("x", 2), booking("y"), booking("pending", 5)],
        }),
      ).baseAmount,
    ).toBe("66666.67");
  });
  it("shares only uncovered cost, independent of whether the contributing passenger paid", () => {
    expect(
      allocateJourneyFare(
        input({
          coverage: [
            { bookingId: "early", intervalId: "whole", baseAmount: "40000" },
          ],
        }),
      ).baseAmount,
    ).toBe("30000.00");
    const free = allocateJourneyFare(
      input({
        coverage: [
          { bookingId: "early", intervalId: "whole", baseAmount: "100000" },
        ],
      }),
    );
    expect(free.totalAmount).toBe("0.00");
    expect(free.platformFee).toBe("0.00");
  });
  it("creates forward commitments using boarded parties, never future pickup reservations", () => {
    const result = allocateJourneyFare(
      input({
        mode: "EARLY",
        exitPosition: point("0.5"),
        intervals: [
          {
            id: "first",
            tripLegId: "leg",
            startFraction: "0",
            endFraction: "0.5",
            amount: "50000",
          },
          {
            id: "last",
            tripLegId: "leg",
            startFraction: "0.5",
            endFraction: "1",
            amount: "50000",
          },
        ],
        events: [event("x", "BOARD", "0", 1)],
      }),
    );
    expect(result.baseAmount).toBe("100000.00");
    expect(result.assignments.filter((a) => a.forward)).toEqual([
      { intervalId: "last", baseAmount: "50000.00", forward: true },
    ]);
  });
  it("does not charge previously assigned coverage again on sequential early exits", () => {
    const result = allocateJourneyFare(
      input({
        mode: "EARLY",
        exitPosition: point("0"),
        events: [event("y", "BOARD", "0", 1)],
        targetBookingId: "y",
        coverage: [
          { bookingId: "x", intervalId: "whole", baseAmount: "50000" },
        ],
      }),
    );
    expect(result.baseAmount).toBe("50000.00");
  });
  it("rejects overcoverage instead of hiding a corrupt allocation", () => {
    expect(() =>
      allocateJourneyFare(
        input({
          coverage: [
            { bookingId: "early", intervalId: "whole", baseAmount: "100001" },
          ],
        }),
      ),
    ).toThrow();
  });
  it("rejects finalization of an unboarded booking", () => {
    expect(() => allocateJourneyFare(input({ events: [] }))).toThrow();
  });
  it("keeps published fee and driver-funded discount separate from the base obligation", () => {
    expect(applyFarePolicy("120000", "0", "10")).toEqual({
      baseAmount: "120000.00",
      discountAmount: "0.00",
      totalAmount: "132000.00",
      platformFee: "12000.00",
      driverEarnings: "120000.00",
    });
    expect(applyFarePolicy("100000", "20", "10").driverEarnings).toBe(
      "78000.00",
    );
  });
});

it("adds one surcharge after verified boarding, outside the platform fee", () => {
  expect(allocateJourneyFare(input({ pickupSurchargeVnd: 2000 }))).toMatchObject({
    baseAmount: "50000.00",
    platformFee: "5000.00",
    totalAmount: "57000.00",
    driverEarnings: "52000.00",
  });
  expect(() => allocateJourneyFare(input({ pickupSurchargeVnd: 2000, events: [] })))
    .toThrow("Chưa thể chốt chi phí");
});
