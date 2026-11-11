import { BookingStatus } from "../../bookings/enums/booking-status.enum";
import { TripStatus } from "../../trips/enums/trip-status.enum";
import { BOOKING_EVENTS as E } from "../../bookings/events/booking-event.constants";
import { RECURRING_ENROLLMENT_NOTICES } from '../../bookings/recurring/recurring-enrollment-notices';
export const MAX_PUSH_ATTEMPTS = 5;
export const PUSH_SCAN_MS = 30_000;
export const PUSH_LEASE_SECONDS = 120;
export interface PushContext {
  bookingStatus?: string;
  tripStatus: string;
  boarded?: boolean;
  alighted?: boolean;
  arrived?: boolean;
  absent?: boolean;
  recurringInvitationActive?: boolean;
}
export function pushRelevant(type: string, c: PushContext): boolean {
  const active =
    c.tripStatus === TripStatus.PUBLISHED ||
    c.tripStatus === TripStatus.IN_PROGRESS;
  const waiting =
    active &&
    c.bookingStatus === BookingStatus.CONFIRMED &&
    !c.boarded &&
    !c.alighted &&
    !c.absent;
  switch (type) {
    case RECURRING_ENROLLMENT_NOTICES.INVITED:
      return c.recurringInvitationActive===true;
    case E.REQUESTED:
      return active && c.bookingStatus === BookingStatus.PENDING;
    case E.CONFIRMED:
      return waiting && !c.arrived;
    case E.ARRIVED:
      return waiting && !!c.arrived;
    case E.BOARDED:
      return (
        active &&
        c.bookingStatus === BookingStatus.CONFIRMED &&
        !!c.boarded &&
        !c.alighted &&
        !c.absent
      );
    case "trip.started":
      return c.tripStatus === TripStatus.IN_PROGRESS;
    case "trip.departure.reminder":
      return c.tripStatus === TripStatus.PUBLISHED;
    default:
      return true; // Historical facts retain their inbox meaning until the send deadline.
  }
}
export function retryDelay(
  attempt: number,
  random: () => number = Math.random,
): number {
  return Math.ceil(
    2000 * 2 ** Math.max(0, Math.min(attempt, 5) - 1) * (1 + random() * 0.25),
  );
}

export class PushRetryError extends Error {
  constructor(readonly delayMs: number) {
    super("Push cần thử lại.");
  }
}
export class PushFailedError extends Error {}
