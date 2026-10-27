import {
  pushRelevant,
  retryDelay,
  MAX_PUSH_ATTEMPTS,
} from "./notification-push-policy";
import { BOOKING_EVENTS as E } from "../../bookings/events/booking-event.constants";
describe("push delivery policy", () => {
  it("skips superseded actionable stages but retains historical alighting", () => {
    const c = {
      bookingStatus: "CONFIRMED",
      tripStatus: "IN_PROGRESS",
      boarded: true,
      alighted: false,
      arrived: true,
      absent: false,
    };
    expect(pushRelevant(E.REQUESTED, c)).toBe(false);
    expect(pushRelevant(E.CONFIRMED, c)).toBe(false);
    expect(pushRelevant(E.ARRIVED, c)).toBe(false);
    expect(pushRelevant(E.BOARDED, c)).toBe(true);
    expect(
      pushRelevant(E.ALIGHTED, {
        ...c,
        alighted: true,
        tripStatus: "COMPLETED",
      }),
    ).toBe(true);
    expect(
      pushRelevant("trip.started", { ...c, tripStatus: "COMPLETED" }),
    ).toBe(false);
  });
  it("bounds five durable attempts and exponential jitter", () => {
    expect(MAX_PUSH_ATTEMPTS).toBe(5);
    expect(retryDelay(1, () => 0)).toBe(2000);
    expect(retryDelay(5, () => 1)).toBe(40000);
  });
});
