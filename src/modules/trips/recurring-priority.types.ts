import type { LegSpan } from '../bookings/engines/seat-capacity.engine';
export type PriorityReleaseReason = 'CLAIMED' | 'DECLINED' | 'EXPIRED' | 'STOPPED' | 'SKIPPED' | 'CONSENT_INVALIDATED' | 'TRIP_TERMINATED' | 'SEATS_UNAVAILABLE' | 'PASSENGER_SCHEDULE_CONFLICT' | 'EXISTING_BOOKING';
export interface PriorityRight {
  id: string; passengerId: string; spans: LegSpan[]; seatsBooked: number; priorityUntil: Date;
}
export interface PriorityAdmission { rights: PriorityRight[] }
