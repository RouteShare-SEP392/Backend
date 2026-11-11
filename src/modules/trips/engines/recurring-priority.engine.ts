import { LegSpan, minimumAvailableSeats } from '../../bookings/engines/seat-capacity.engine';
import type { PriorityRight } from '../recurring-priority.types';

/** Admission only. Never pass rights into fare or actual occupancy engines. */
export function availableWithPriority(total:number,candidate:readonly LegSpan[],confirmed:readonly (LegSpan & {seatsBooked:number})[],
  rights:readonly PriorityRight[],claimantId?:string):number {
  const protectedSpans=rights.filter(right=>right.passengerId!==claimantId)
    .flatMap(right=>right.spans.map(span=>({...span,seatsBooked:right.seatsBooked})));
  return minimumAvailableSeats(total,candidate,[...confirmed,...protectedSpans]);
}
