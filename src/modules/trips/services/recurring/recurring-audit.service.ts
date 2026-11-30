import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../../../users/enums/user-role.enum';
import { TripAuditFilter } from '../../dto/trip-change-audit.dto';
import { recurringPage, recurringPageInput } from '../../utils/recurring-page';
import { RecurringEnrollmentActionAuditPage, RecurringWorkAuditPage } from '../../dto/recurring-audit.dto';

const NOTICE_COUNTS=`count(*)::int AS "inboxCount",count(*) FILTER(WHERE n.read_at IS NOT NULL)::int AS "readCount",
  count(*) FILTER(WHERE EXISTS(SELECT 1 FROM notification_push_devices p WHERE p.notification_id=n.id AND p.state='ACCEPTED'))::int AS "providerAcceptedCount"`;
@Injectable()
export class RecurringAuditService {
  constructor(private readonly db:DataSource) {}
  enrollmentChanges(role:UserRole,filter:TripAuditFilter={}):Promise<RecurringEnrollmentActionAuditPage> {return this.list(role,filter,false);}
  work(role:UserRole,filter:TripAuditFilter={}):Promise<RecurringWorkAuditPage> {return this.list(role,filter,true);}
  private list(role:UserRole,filter:TripAuditFilter,work:false):Promise<RecurringEnrollmentActionAuditPage>;
  private list(role:UserRole,filter:TripAuditFilter,work:true):Promise<RecurringWorkAuditPage>;
  private async list(role:UserRole,filter:TripAuditFilter,work:boolean):Promise<RecurringEnrollmentActionAuditPage|RecurringWorkAuditPage> {
    if(role!==UserRole.ADMIN)throw new ForbiddenException('Chỉ quản trị viên được xem lịch sử định kỳ.');
    for(const key of ['tripId','driverId','templateId'] as const)if(filter[key]&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(filter[key]))
      throw new BadRequestException('Bộ lọc không hợp lệ.');
    const scope=`admin-recurring:${work?'work':'changes'}:${filter.driverId??''}:${filter.templateId??''}:${filter.tripId??''}`;
    const first=filter.first??20,{cursor}=recurringPageInput(scope,first,filter.after);
    const params:unknown[]=[first+1],where:string[]=[];
    const add=(sql:string,value:unknown)=>{params.push(value);where.push(`${sql}$${params.length}`);};
    if(filter.driverId)add('t.owner_id=',filter.driverId);
    if(filter.templateId)add('t.id=',filter.templateId);
    if(filter.tripId) {
      params.push(filter.tripId);where.push(`EXISTS(SELECT 1 FROM recurring_trip_occurrences o WHERE o.template_id=t.id AND (o.current_trip_id=$${params.length}
        OR EXISTS(SELECT 1 FROM recurring_trip_enrollment_occurrences r WHERE r.occurrence_id=o.id AND r.trip_id=$${params.length})))`);
    }
    if(!work)where.push("c.operation<>'CANCEL_PREVIEW'");
    if(cursor){params.push(...cursor);where.push(`(c.created_at,c.id)<($${params.length-1}::timestamptz,$${params.length}::uuid)`);}
    const common=`c.id,c.created_at AS "createdAt",to_char(c.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time,t.id AS "templateId"`;
    const rows=await this.db.query(work?`SELECT ${common},c.enrollment_id AS "enrollmentId",c.occurrence_id AS "occurrenceId",c.kind,c.state,c.dates,
        c.template_version AS "templateVersion",c.authorization_version AS "authorizationVersion",c.due_at AS "dueAt",c.retry_at AS "retryAt",
        c.attempts,c.last_error_code AS "lastErrorCode",c.result::text AS "resultJson",
        jsonb_build_object('scope','WORK_OR_OCCURRENCE','inboxCount',counts."inboxCount",'readCount',counts."readCount",'providerAcceptedCount',counts."providerAcceptedCount") AS notices
      FROM recurring_work_outbox c JOIN recurring_trip_templates t ON t.id=c.template_id
      LEFT JOIN recurring_trip_enrollment_occurrences r ON r.enrollment_id=c.enrollment_id AND r.occurrence_id=c.occurrence_id
      LEFT JOIN LATERAL(SELECT ${NOTICE_COUNTS} FROM notifications n WHERE (n.recurring_template_id=t.id OR n.recurring_enrollment_id=c.enrollment_id) AND (
        n.event_id=substr(encode(digest(n.notification_type||':'||c.id::text,'sha256'),'hex'),1,32)::uuid OR
        (r.id IS NOT NULL AND n.recurring_enrollment_id=r.enrollment_id AND n.event_id=substr(encode(digest(n.notification_type||':'||r.id::text,'sha256'),'hex'),1,32)::uuid))) counts ON true
      ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY c.created_at DESC,c.id DESC LIMIT $1`
      :`SELECT ${common},c.enrollment_id AS "enrollmentId",c.actor_id AS "actorId",u.full_name AS "actorName",c.operation,
        c.before_values::text AS "beforeJson",c.after_values::text AS "afterJson",c.result::text AS "resultJson",
        c.before_values->>'status' AS "previousStatus",c.after_values->>'status' AS "nextStatus",
        CASE WHEN jsonb_typeof(c.after_values#>'{approvedScope,weekdays}')='array'
          THEN c.after_values#>'{approvedScope,weekdays}' END AS "approvedWeekdays",
        CASE WHEN jsonb_typeof(c.after_values->'pendingWeekdays')='array'
          THEN c.after_values->'pendingWeekdays' END AS "pendingWeekdays",
        jsonb_build_object('scope','ENROLLMENT','inboxCount',counts."inboxCount",'readCount',counts."readCount",'providerAcceptedCount',counts."providerAcceptedCount") AS notices
      FROM recurring_trip_enrollment_changes c JOIN recurring_trip_enrollments e ON e.id=c.enrollment_id
      JOIN recurring_trip_templates t ON t.id=e.template_id JOIN users u ON u.id=c.actor_id
      LEFT JOIN LATERAL(SELECT ${NOTICE_COUNTS} FROM notifications n WHERE n.recurring_enrollment_id=e.id) counts ON true
      ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY c.created_at DESC,c.id DESC LIMIT $1`,params);
    return recurringPage(rows,first,scope) as unknown as RecurringEnrollmentActionAuditPage|RecurringWorkAuditPage;
  }
}
