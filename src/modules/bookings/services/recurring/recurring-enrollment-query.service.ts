import { ForbiddenException, Injectable } from '@nestjs/common';
import { StorageService } from '../../../../core/storage/storage.service';
import { DataSource } from 'typeorm';
import { RecurringTripEnrollment } from '../../entities/recurring-trip-enrollment.entity';
import { RecurringTripTemplate } from '../../../trips/entities/recurring-trip-template.entity';
import { recurringPage, recurringPageInput } from '../../../trips/utils/recurring-page';
import type { RecurringEnrollmentView } from '../../dto/recurring-enrollment.dto';

const ENROLLMENT_SELECT=`e.id,e.template_id AS "templateId",e.passenger_id AS "passengerId",e.mode,e.status,e.version,
  e.template_version AS "templateVersion",e.scope,e.pending_weekdays AS "pendingWeekdays",e.approved_scope AS "approvedScope",e.created_at AS "createdAt",e.approved_at AS "approvedAt",e.stopped_at AS "stoppedAt",
  (e.stopped_by=t.owner_id) AS "stoppedByDriver",
  (t.archived_at IS NULL AND NOT EXISTS(
    SELECT 1 FROM recurring_trip_occurrences o JOIN trips p ON p.id=o.current_trip_id
    WHERE o.template_id=t.id AND p.status='PUBLISHED' AND p.departure_time>clock_timestamp()
  )) AS "waitingForTrips",
  ARRAY(SELECT DISTINCT to_char(o.local_date,'YYYY-MM-DD')
    FROM recurring_trip_enrollment_occurrences r
    JOIN recurring_trip_occurrences o ON o.id=r.occurrence_id
    JOIN bookings b ON b.id=r.booking_id
    WHERE r.enrollment_id=e.id AND b.status IN ('PENDING','CONFIRMED')
      AND b.planned_pickup_time>clock_timestamp()
    ORDER BY 1) AS "retainedUpcomingDates",
  (SELECT b.planned_dropoff_time
    FROM recurring_trip_enrollment_occurrences r JOIN bookings b ON b.id=r.booking_id
    WHERE r.enrollment_id=e.id AND b.status='CONFIRMED' AND b.planned_pickup_time>clock_timestamp()
    ORDER BY b.planned_pickup_time, b.id LIMIT 1) AS "nextBookedDropoffAt",
  u.full_name AS "passengerName",t.prepared#>>'{input,origin,stopName}' AS "originName",t.prepared#>>'{input,destination,stopName}' AS "destinationName",
  to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time`;
@Injectable()
export class RecurringEnrollmentQueryService {
  constructor(private readonly db:DataSource, private readonly storage: StorageService) {}
  async detail(actorId:string,enrollmentId:string) {
    const [row]=await this.db.query(`SELECT ${ENROLLMENT_SELECT}, d.full_name AS "driverName", d.avatar_url AS "storedDriverAvatar",
      d.id AS "driverId", v.model AS "vehicleModel"
      FROM recurring_trip_enrollments e
      JOIN recurring_trip_templates t ON t.id=e.template_id JOIN users u ON u.id=e.passenger_id
      JOIN users d ON d.id=t.owner_id
      LEFT JOIN vehicles v ON v.id::text=t.prepared#>>'{input,vehicleId}'
      WHERE e.id=$1 AND (e.passenger_id=$2 OR t.owner_id=$2)`,[enrollmentId,actorId]);
    if(!row)throw new ForbiddenException('Bạn không có quyền xem đăng ký này.');
    const { cursor_time, storedDriverAvatar, driverId, ...item } = row;
    const driverAvatarUrl = !storedDriverAvatar ? null : this.storage.isGoogleAvatar(storedDriverAvatar)
      ? storedDriverAvatar
      : await this.storage.getReadSasUrl(storedDriverAvatar, driverId, 'AVATAR').catch(() => null);
    return { ...item, driverAvatarUrl };
  }
  mine(passengerId:string,first=20,after?:string) {return this.list(passengerId,null,first,after);}
  async driver(driverId:string,templateId:string,first=20,after?:string) {
    const owned=await this.db.getRepository(RecurringTripTemplate).existsBy({id:templateId,ownerId:driverId});
    if(!owned)throw new ForbiddenException('Bạn không sở hữu lịch định kỳ này.');
    return this.list(driverId,templateId,first,after);
  }
  private async list(actorId:string,templateId:string|null,first:number,after?:string) {
    const scope=templateId?`driver:${actorId}:${templateId}`:`enrollments:${actorId}`,{cursor}=recurringPageInput(scope,first,after);
    const rows=await this.db.query<Array<RecurringEnrollmentView & { storedPassengerAvatar?: string | null; cursor_time: string }>>(`SELECT ${ENROLLMENT_SELECT}${templateId ? ' ,u.avatar_url AS "storedPassengerAvatar"' : ''} FROM recurring_trip_enrollments e
      JOIN recurring_trip_templates t ON t.id=e.template_id JOIN users u ON u.id=e.passenger_id
      WHERE ${templateId?'t.owner_id=$1 AND e.template_id=$3':'e.passenger_id=$1'}
      ${cursor?`AND (e.created_at,e.id)<($${templateId?4:3}::timestamptz,$${templateId?5:4}::uuid)`:''}
      ORDER BY e.created_at DESC,e.id DESC LIMIT $2`,[actorId,first+1,...(templateId?[templateId]:[]),...(cursor??[])]);
    const page = recurringPage(rows, first, scope);
    if (!templateId) return page;
    return { ...page, items: await Promise.all(page.items.map(async (row) => {
      const { storedPassengerAvatar, ...item } = row;
      const passengerAvatarUrl = !storedPassengerAvatar ? null : this.storage.isGoogleAvatar(storedPassengerAvatar)
        ? storedPassengerAvatar
        : await this.storage.getReadSasUrl(storedPassengerAvatar, item.passengerId, 'AVATAR').catch(() => null);
      return { ...item, passengerAvatarUrl };
    })) };
  }
  async activeForTemplate(passengerId:string,templateId:string) {
    const [row]=await this.db.query(`SELECT id FROM recurring_trip_enrollments
      WHERE passenger_id=$1 AND template_id=$2 AND status IN ('PENDING_APPROVAL','APPROVED','NEEDS_CONSENT')
      LIMIT 1`,[passengerId,templateId]);
    return row ? this.detail(passengerId,row.id) : null;
  }
  async occurrences(actorId:string,enrollmentId:string,first=20,after?:string) {
    await this.detail(actorId,enrollmentId);
    const scope=`enrollment-dates:${actorId}:${enrollmentId}`,{cursor}=recurringPageInput(scope,first,after);
    const rows=await this.db.query(`SELECT r.id,r.occurrence_id AS "occurrenceId",r.trip_id AS "tripId",r.booking_id AS "bookingId",
      r.state,r.reason_code AS "reasonCode",r.priority_until AS "priorityUntil",r.released_at AS "releasedAt",r.release_reason AS "releaseReason",
      r.seats_booked AS "seatsBooked",to_char(o.local_date,'YYYY-MM-DD') AS "localDate",t.status AS "tripStatus",
      t.departure_time AS "departureTime",t.replacement_trip_id AS "replacementTripId",b.planned_pickup_time AS "plannedPickupTime", b.planned_dropoff_time AS "plannedDropoffTime",
      b.status AS "bookingStatus",o.current_trip_id AS "currentTripId",
      r.consent_snapshot AS "acceptedScope",to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
      FROM recurring_trip_enrollment_occurrences r JOIN recurring_trip_occurrences o ON o.id=r.occurrence_id
      JOIN trips t ON t.id=r.trip_id LEFT JOIN bookings b ON b.id=r.booking_id
      WHERE r.enrollment_id=$1 ${cursor?'AND (r.created_at,r.id)<($3::timestamptz,$4::uuid)':''}
      ORDER BY r.created_at DESC,r.id DESC LIMIT $2`,cursor?[enrollmentId,first+1,...cursor]:[enrollmentId,first+1]);
    return recurringPage(rows,first,scope);
  }
  async exceptions(actorId:string,enrollmentId:string) {
    await this.detail(actorId,enrollmentId);
    return this.db.query(`SELECT id,to_char(from_local_date,'YYYY-MM-DD') AS "fromLocalDate",to_char(through_local_date,'YYYY-MM-DD') AS "throughLocalDate",reason
      FROM recurring_trip_enrollment_exceptions WHERE enrollment_id=$1 ORDER BY from_local_date DESC,id DESC LIMIT 100`,[enrollmentId]);
  }
}
