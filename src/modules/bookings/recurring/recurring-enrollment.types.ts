import type { LegSpan } from '../engines/seat-capacity.engine';

export enum EnrollmentMode { AUTO_BOOK = 'AUTO_BOOK', REMIND_TO_BOOK = 'REMIND_TO_BOOK' }
export enum EnrollmentStatus {
  PENDING_APPROVAL = 'PENDING_APPROVAL', APPROVED = 'APPROVED', NEEDS_CONSENT = 'NEEDS_CONSENT', REJECTED = 'REJECTED', STOPPED = 'STOPPED',
}
export interface GeoPoint { latitude: number; longitude: number }
export interface RecurringScope {
  weekdays: number[]; seatsBooked: number; pickup: GeoPoint; dropoff: GeoPoint;
  pickupLabel: string; dropoffLabel: string; pickupWindowStart: string; pickupWindowEnd: string; maxCostPerKm: string;
  routeFingerprint?: string; vehicleType?: string;
  /** Server-owned dated grant; changing follow never widens an older reminder grant. */
  enrollmentMode?: EnrollmentMode;
}
export interface MutationIdentity { clientRequestId: string; expectedVersion: number }
export interface EnrollmentMutation extends MutationIdentity { enrollmentId: string }
export type RecurringReasonCode = 'CONSENT_REQUIRED' | 'PASSENGER_SCHEDULE_CONFLICT' | 'SEATS_UNAVAILABLE' | 'CONDUCT_POINTS_EXHAUSTED' | 'ACCOUNT_LOCK_REQUESTED'
  | 'STOPPED' | 'SKIPPED' | 'EXPIRED' | 'TRIP_TERMINATED' | 'STALE_VERSION' | 'EXISTING_BOOKING';
export interface DatedScope {
  departureWeekday: number; plannedPickupTime: Date; costPerKm: string; seatsOffered: number; materialScopeChanged: boolean;
}
export interface ConsentDecision { allowed: boolean; reasonCode?: RecurringReasonCode }
export interface EnrollmentOutcome {
  enrollmentId: string; occurrenceId: string; state: 'INVITED' | 'BOOKED' | 'SKIPPED' | 'BLOCKED' | 'OBSOLETE';
  reasonCode?: RecurringReasonCode; bookingId?: string;
}
export interface TemplatePositions {
  pickup: {legIndex: number; fraction: string}; dropoff: {legIndex: number; fraction: string};
}
export type DatedEnrollmentState = 'READY' | EnrollmentOutcome['state'];
export interface RecurringCancellationPreview {
  enrollmentId: string; previewToken: string;
  bookings: Array<{bookingId: string; localDate: string; eligible: boolean; reason?: string}>;
}
export interface RecurringCancellationResult {
  enrollmentId: string; stopped: boolean;
  outcomes: Array<{bookingId: string; state: 'CANCELLED' | 'PRESERVED' | 'UNAVAILABLE'; reason?: string}>;
}
export type RecurringSpan = LegSpan;
