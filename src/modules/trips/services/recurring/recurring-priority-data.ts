import { EntityManager } from 'typeorm';
import type { PriorityAdmission, PriorityReleaseReason } from '../../recurring-priority.types';

export async function readRecurringPriority(manager:Pick<EntityManager,'query'>,tripIds:string[]):Promise<Map<string,PriorityAdmission>> {
  const result=new Map(tripIds.map(id=>[id,{rights:[]} as PriorityAdmission]));
  if(!tripIds.length) return result;
  const rows=await manager.query(`SELECT r.id,r.trip_id,r.passenger_id,r.spans,r.seats_booked,r.priority_until
    FROM recurring_trip_enrollment_occurrences r JOIN trips t ON t.id=r.trip_id
    WHERE r.trip_id=ANY($1::uuid[]) AND r.released_at IS NULL AND r.priority_until>clock_timestamp()
      AND t.status='PUBLISHED' AND t.departure_time>clock_timestamp()`,[tripIds]);
  for(const row of rows) result.get(row.trip_id)?.rights.push({id:row.id,passengerId:row.passenger_id,spans:row.spans,seatsBooked:Number(row.seats_booked),priorityUntil:new Date(row.priority_until)});
  return result;
}
export async function lockRecurringTripFence(manager:EntityManager,tripId:string):Promise<void> {
  await manager.query(`SELECT t.id FROM recurring_trip_templates t JOIN recurring_trip_occurrences o ON o.template_id=t.id
    WHERE o.current_trip_id=$1 FOR UPDATE OF t`,[tripId]);
}
export async function lockPassengerSchedule(manager:EntityManager,passengerId:string):Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`passenger-confirmed-schedule:${passengerId}`]);
}
export async function consumeConfirmedRecurringRights(manager:EntityManager,bookingId:string):Promise<void> {
  await manager.query(`UPDATE recurring_trip_enrollment_occurrences r SET released_at=clock_timestamp(),
    release_reason=CASE WHEN r.priority_until>clock_timestamp() THEN 'CLAIMED' ELSE 'EXPIRED' END,
    state='BOOKED',booking_id=b.id,updated_at=clock_timestamp()
    FROM bookings b WHERE b.id=$1 AND b.status='CONFIRMED' AND b.passenger_id=r.passenger_id AND b.trip_id=r.trip_id
      AND r.released_at IS NULL`,[bookingId]);
}
export async function releaseTripPriority(manager:EntityManager,tripId:string,reason:PriorityReleaseReason='TRIP_TERMINATED'):Promise<void> {
  await manager.query(`UPDATE recurring_trip_enrollment_occurrences SET released_at=clock_timestamp(),release_reason=$2,
    state='OBSOLETE',updated_at=clock_timestamp() WHERE trip_id=$1 AND released_at IS NULL AND booking_id IS NULL`,[tripId,reason]);
}
