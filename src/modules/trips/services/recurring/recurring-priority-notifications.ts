import { EntityManager } from 'typeorm';
import { Trip } from '../../entities/trip.entity';
import { TripStatus } from '../../enums/trip-status.enum';
import { NotificationDeliveryService, CreatedNotification } from '../../../notifications/services/notification-delivery.service';
import { lifecycleNotificationId } from '../../../notifications/utils/lifecycle-notification-id';
import { vietnamNotificationTime } from '../../../notifications/services/notification-content';
import { RECURRING_ENROLLMENT_NOTICES as NOTICES } from '../../../bookings/recurring/recurring-enrollment-notices';
import { evaluateRecurringConsent } from '../../../bookings/engines/recurring-consent.engine';

export async function terminateRecurringPriority(manager:EntityManager,trip:Trip,delivery:NotificationDeliveryService):Promise<CreatedNotification[]> {
  const rights=await manager.query(`WITH released AS (UPDATE recurring_trip_enrollment_occurrences SET released_at=clock_timestamp(),
    release_reason=CASE WHEN priority_until<=clock_timestamp() THEN 'EXPIRED' ELSE 'TRIP_TERMINATED' END,
    reason_code='TRIP_TERMINATED',state='OBSOLETE',updated_at=clock_timestamp()
    WHERE trip_id=$1 AND released_at IS NULL AND booking_id IS NULL RETURNING id,enrollment_id,passenger_id) SELECT * FROM released`,[trip.id]);
  const title=trip.status===TripStatus.IN_PROGRESS?'Chuyến định kỳ đã bắt đầu':trip.status===TripStatus.CANCELLED?'Chuyến định kỳ đã hủy':'Chuyến định kỳ đã hết hạn';
  const created:CreatedNotification[]=[];
  for(const right of rights) created.push(...await delivery.persist(manager,{
    eventId:lifecycleNotificationId(NOTICES.CHANGED,`${trip.id}:${trip.revision??1}:${right.id}:${trip.status}`),type:NOTICES.CHANGED,
    recurringEnrollmentId:right.enrollment_id,aggregateVersion:trip.revision??1,messages:[{recipientId:right.passenger_id,title,
      body:`Chuyến khởi hành ${vietnamNotificationTime(trip.departureTime)} không còn nhận đăng ký. Suất ưu tiên chưa dùng đã kết thúc.`}],
  }));
  return created;
}

export async function retimeRecurringPriority(manager:EntityManager,trip:Trip,delivery:NotificationDeliveryService):Promise<CreatedNotification[]> {
  const rights=await manager.query(`SELECT r.id,r.enrollment_id,r.passenger_id,r.consent_snapshot,extract(dow FROM o.local_date)::int AS departure_weekday,tl.cost_per_km,
    s.planned_departure_time+rl.duration_seconds*(r.spans->0->>'startFraction')::double precision*interval '1 second' AS pickup_at
    FROM recurring_trip_enrollment_occurrences r JOIN recurring_trip_occurrences o ON o.id=r.occurrence_id
    JOIN trip_legs tl ON tl.id=(r.spans->0->>'tripLegId')::uuid AND tl.trip_id=r.trip_id
    JOIN trip_route_legs rl ON rl.id=tl.route_leg_id AND rl.trip_id=tl.trip_id
    JOIN trip_stops s ON s.trip_id=tl.trip_id AND s.sequence_order=tl.sequence_order
    WHERE r.trip_id=$1 AND r.released_at IS NULL AND r.booking_id IS NULL AND r.priority_until>clock_timestamp() FOR UPDATE OF r`,[trip.id]);
  const created:CreatedNotification[]=[];
  for(const right of rights) {
    const allowed=evaluateRecurringConsent(right.consent_snapshot,{departureWeekday:Number(right.departure_weekday),
      plannedPickupTime:new Date(right.pickup_at),costPerKm:String(right.cost_per_km),seatsOffered:trip.totalSeatsOffered,materialScopeChanged:false}).allowed;
    if(allowed) await manager.query('UPDATE recurring_trip_enrollment_occurrences SET priority_until=LEAST(priority_until,$2),updated_at=clock_timestamp() WHERE id=$1',[right.id,trip.departureTime]);
    else await manager.query(`UPDATE recurring_trip_enrollment_occurrences SET released_at=clock_timestamp(),release_reason='CONSENT_INVALIDATED',
      reason_code='CONSENT_REQUIRED',state='OBSOLETE',updated_at=clock_timestamp() WHERE id=$1`,[right.id]);
    const type=allowed?NOTICES.CHANGED:NOTICES.CONSENT_REQUIRED;
    created.push(...await delivery.persist(manager,{eventId:lifecycleNotificationId(type,`${trip.id}:${trip.revision}:${right.id}:retime`),type,
      recurringEnrollmentId:right.enrollment_id,aggregateVersion:trip.revision,messages:[{recipientId:right.passenger_id,
        title:allowed?'Giờ chuyến định kỳ đã đổi':'Chuyến định kỳ cần xem lại',
        body:`${right.consent_snapshot.pickupLabel} → ${right.consent_snapshot.dropoffLabel} · Giờ đón mới ${vietnamNotificationTime(new Date(right.pickup_at))}. ${allowed?'Suất ưu tiên giữ hạn cũ, có giới hạn theo giờ khởi hành mới.':'Giờ mới nằm ngoài phạm vi đã đồng ý. Hãy xem lại chuyến trước khi đăng ký.'}`}]}));
  }
  return created;
}
