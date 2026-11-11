import type { EntityManager } from 'typeorm';
import { RECURRING_ENROLLMENT_NOTICES } from '../../bookings/recurring/recurring-enrollment-notices';

/** Bind the invitation to its exact dated grant, not any later date on the enrollment. */
export async function recurringInvitationIsCurrent(manager:Pick<EntityManager,'query'>,notificationId:string):Promise<boolean> {
  const [row]=await manager.query(`SELECT EXISTS(SELECT 1 FROM notifications n
    JOIN recurring_trip_enrollments e ON e.id=n.recurring_enrollment_id AND e.passenger_id=n.recipient_id
    JOIN recurring_trip_enrollment_occurrences r ON r.enrollment_id=e.id
    JOIN trips t ON t.id=r.trip_id WHERE n.id=$1 AND n.notification_type=$2
      AND n.event_id=substr(encode(digest($2||':'||r.id::text,'sha256'),'hex'),1,32)::uuid
      AND e.status NOT IN ('STOPPED','REJECTED') AND r.state='INVITED' AND r.booking_id IS NULL
      AND r.released_at IS NULL AND r.priority_until>clock_timestamp()
      AND t.status='PUBLISHED' AND t.departure_time>clock_timestamp()) AS active`,[notificationId,RECURRING_ENROLLMENT_NOTICES.INVITED]);
  return row?.active===true;
}
