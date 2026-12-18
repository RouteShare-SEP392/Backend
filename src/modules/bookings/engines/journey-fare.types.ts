export interface RoutePosition {
  tripLegId: string;
  fraction: string;
}
export interface FareInterval {
  id: string;
  tripLegId: string;
  startFraction: string;
  endFraction: string;
  amount: string;
}
export interface FareBooking {
  id: string;
  seats: number;
  pickup: RoutePosition;
  dropoff: RoutePosition;
  discountPercent: string;
}
export interface FareEvent {
  bookingId: string;
  type: "BOARD" | "ALIGHT";
  position: RoutePosition;
  order: number;
}
export interface FareCoverage {
  bookingId: string;
  intervalId: string;
  baseAmount: string;
}
export interface JourneyFareInput {
  targetBookingId: string;
  mode: "NORMAL" | "EARLY";
  exitPosition: RoutePosition;
  feePercent: string;
  pickupSurchargeVnd?: number;
  roundPayable?: boolean | "UNIT";
  legs: Array<{ id: string; sequenceOrder: number }>;
  intervals: FareInterval[];
  bookings: FareBooking[];
  events: FareEvent[];
  coverage: FareCoverage[];
}
export interface FareAmounts {
  baseAmount: string;
  discountAmount: string;
  totalAmount: string;
  platformFee: string;
  driverEarnings: string;
}
export interface JourneyFareAllocation extends FareAmounts {
  assignments: Array<{
    intervalId: string;
    baseAmount: string;
    forward: boolean;
  }>;
}
