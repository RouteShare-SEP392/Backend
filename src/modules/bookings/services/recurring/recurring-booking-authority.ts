import { ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Trip } from '../../../trips/entities/trip.entity';
import { LegSpan } from '../../engines/seat-capacity.engine';
import { evaluateRecurringConsent } from '../../engines/recurring-consent.engine';
import { RecurringScope } from '../../recurring/recurring-enrollment.types';

export function sameRecurringSpans(a:readonly LegSpan[],b:readonly LegSpan[]):boolean {
  const key=(spans:readonly LegSpan[])=>JSON.stringify(spans.map(s=>[s.tripLegId,Number(s.startFraction).toFixed(9),Number(s.endFraction).toFixed(9)]).sort());
  return key(a)===key(b);
}
export async function assertRecurringBookingAuthority(manager:EntityManager,id:string,passengerId:string,trip:Trip,spans:readonly LegSpan[],
  seatsBooked:number,pickupAt:Date,costPerKm:string):Promise<void> {
  const [right]=await manager.query(`SELECT r.*,e.scope AS accepted_scope,e.approved_scope,extract(dow FROM o.local_date)::int AS weekday
    FROM recurring_trip_enrollment_occurrences r JOIN recurring_trip_enrollments e ON e.id=r.enrollment_id
    JOIN recurring_trip_occurrences o ON o.id=r.occurrence_id JOIN trips t ON t.id=r.trip_id
    WHERE r.id=$1 AND r.passenger_id=$2 AND r.trip_id=$3 AND r.booking_id IS NULL AND r.released_at IS NULL
      AND r.priority_until>clock_timestamp() AND t.status='PUBLISHED' AND t.departure_time>clock_timestamp()
      AND e.status NOT IN ('STOPPED','REJECTED') AND e.approved_scope IS NOT NULL AND e.approved_at IS NOT NULL FOR UPDATE OF r`,[id,passengerId,trip.id]);
  if(!right || Number(right.seats_booked)!==seatsBooked || !sameRecurringSpans(right.spans,spans))
    throw new ConflictException('Suất ưu tiên không khớp chặng, số chỗ hoặc đã hết hạn.');
  const snapshot:RecurringScope=right.consent_snapshot;
  const dated={departureWeekday:Number(right.weekday),plannedPickupTime:pickupAt,costPerKm,seatsOffered:trip.totalSeatsOffered,materialScopeChanged:false};
  for(const scope of [snapshot,right.accepted_scope,right.approved_scope] as RecurringScope[]) {
    const same=scope && scope.seatsBooked===seatsBooked && scope.pickup.latitude===snapshot.pickup.latitude && scope.pickup.longitude===snapshot.pickup.longitude &&
      scope.dropoff.latitude===snapshot.dropoff.latitude && scope.dropoff.longitude===snapshot.dropoff.longitude;
    if(!same || !evaluateRecurringConsent(scope,dated).allowed) throw new ConflictException('Chuyến nằm ngoài phạm vi định kỳ đã đồng ý.');
  }
}
export async function finalizeRecurringBookingAuthority(manager:EntityManager,rightId:string,bookingId:string):Promise<void> {
  const rows=await manager.query(`WITH claimed AS (UPDATE recurring_trip_enrollment_occurrences r
    SET released_at=clock_timestamp(),release_reason='CLAIMED',state='BOOKED',booking_id=b.id,updated_at=clock_timestamp()
    FROM bookings b, trips t, recurring_trip_enrollments e
    WHERE r.id=$1 AND b.id=$2 AND b.status='CONFIRMED' AND b.trip_id=r.trip_id AND b.passenger_id=r.passenger_id
      AND t.id=r.trip_id AND t.status='PUBLISHED' AND t.departure_time>clock_timestamp() AND e.id=r.enrollment_id
      AND e.status NOT IN ('STOPPED','REJECTED') AND r.released_at IS NULL AND r.priority_until>clock_timestamp()
    RETURNING r.id) SELECT * FROM claimed`,[rightId,bookingId]);
  if(rows.length!==1) throw new ConflictException('Suất ưu tiên đã hết hạn; chưa xác nhận đặt chỗ.');
}
