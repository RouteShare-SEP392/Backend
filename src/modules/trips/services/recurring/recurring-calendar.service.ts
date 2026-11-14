import { ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { recurringPage, recurringPageInput } from '../../utils/recurring-page';
import { RecurringCalendarPage, PublicRecurringTemplateView } from '../../dto/recurring-calendar.dto';
@Injectable()
export class RecurringCalendarService {
  constructor(private readonly db:DataSource) {}
  async schedule(actorId:string,templateId:string,first=20,after?:string):Promise<RecurringCalendarPage> {
    const scope=`calendar:${actorId}:${templateId}`,{cursor}=recurringPageInput(scope,first,after);
    const [template]=await this.db.query(`SELECT t.id,t.version,t.weekdays,t.local_time AS "localTime",
      t.prepared#>>'{input,origin,stopName}' AS "originName",t.prepared#>>'{input,destination,stopName}' AS "destinationName",
      t.prepared#>>'{input,costPerKm}' AS "costPerKm",(t.prepared#>>'{input,totalSeatsOffered}')::int AS "totalSeatsOffered",
      t.prepared#>>'{vehicle,vehicleType}' AS "vehicleType",
      CASE WHEN t.archived_at IS NOT NULL THEN 'ARCHIVED'
        WHEN EXISTS(SELECT 1 FROM recurring_trip_occurrences o JOIN trips p ON p.id=o.current_trip_id
          WHERE o.template_id=t.id AND p.status='PUBLISHED' AND p.departure_time>clock_timestamp())
        THEN 'OPEN' ELSE 'WAITING' END AS "registrationStatus"
      FROM recurring_trip_templates t WHERE t.id=$1 AND (t.owner_id=$2
        OR EXISTS(SELECT 1 FROM recurring_trip_enrollments e WHERE e.template_id=t.id AND e.passenger_id=$2)
        OR EXISTS(SELECT 1 FROM recurring_trip_occurrences o JOIN bookings b ON b.trip_id=o.current_trip_id WHERE o.template_id=t.id AND b.passenger_id=$2)
        OR EXISTS(SELECT 1 FROM recurring_trip_occurrences o JOIN trips p ON p.id=o.current_trip_id
          WHERE o.template_id=t.id AND p.status='PUBLISHED' AND p.departure_time>clock_timestamp()))`,[templateId,actorId]);
    if(!template)throw new ForbiddenException('Lịch định kỳ không còn công khai hoặc bạn không có quyền xem.');
    const rows=await this.db.query(`SELECT o.id,to_char(o.local_date,'YYYY-MM-DD') AS "localDate",to_char(o.local_date,'YYYY-MM-DD') AS cursor_time,
      t.id AS "tripId",t.status,t.departure_time AS "departureTime",t.estimated_arrival_time AS "estimatedArrivalTime",
      t.total_seats_offered AS "totalSeatsOffered",o.published_at AS "publishedAt",
      t.status='PUBLISHED' AND t.departure_time>clock_timestamp() AS "canBook"
      FROM recurring_trip_occurrences o JOIN trips t ON t.id=o.current_trip_id
      WHERE o.template_id=$1 AND o.local_date>=(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
      ${cursor?'AND (o.local_date,o.id)>($3::date,$4::uuid)':''}
      ORDER BY o.local_date,o.id LIMIT $2`,cursor?[templateId,first+1,...cursor]:[templateId,first+1]);
    return {template,...recurringPage(rows,first,scope)} as RecurringCalendarPage;
  }
}
