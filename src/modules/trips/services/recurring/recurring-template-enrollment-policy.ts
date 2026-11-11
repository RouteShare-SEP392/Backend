import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { EntityManager } from 'typeorm';
import { RecurringTripTemplate } from '../../entities/recurring-trip-template.entity';
import { RecurringTemplateSnapshot } from '../../entities/recurring-trip-template-change.entity';
import { RecurringTripEnrollment } from '../../../bookings/entities/recurring-trip-enrollment.entity';
import { RecurringTripEnrollmentChange } from '../../../bookings/entities/recurring-trip-enrollment-change.entity';
import { EnrollmentStatus } from '../../../bookings/recurring/recurring-enrollment.types';
import { recurringDemandFits, evaluateRecurringConsent } from '../../../bookings/engines/recurring-consent.engine';
import { templateRouteFingerprint } from '../../engines/recurring-template-scope.engine';
import { recurringDates, recurringDeparture } from '../../engines/recurring-trip.engine';
import { NotificationDeliveryService, CreatedNotification } from '../../../notifications/services/notification-delivery.service';
import { RECURRING_ENROLLMENT_NOTICES } from '../../../bookings/recurring/recurring-enrollment-notices';
import { enrollmentFingerprint } from '../../../bookings/services/recurring/recurring-enrollment-transaction';

// Caller holds the template fence. Template edits affect future publication,
// never the rights/bookings already initialized for saved dated trips.
export async function applyTemplateEnrollmentPolicy(manager:EntityManager,template:RecurringTripTemplate,
  before:RecurringTemplateSnapshot,delivery:NotificationDeliveryService):Promise<CreatedNotification[]> {
  const rows: RecurringTripEnrollment[]=(await manager.query(`SELECT * FROM recurring_trip_enrollments WHERE template_id=$1
    AND status IN ('APPROVED','NEEDS_CONSENT','PENDING_APPROVAL') AND approved_scope IS NOT NULL ORDER BY id`,[template.id]))
    .map(row=>manager.create(RecurringTripEnrollment,{
      id:row.id,templateId:row.template_id,passengerId:row.passenger_id,mode:row.mode,status:row.status,version:row.version,
      templateVersion:row.template_version,scope:row.scope,approvedScope:row.approved_scope,consentVersion:row.consent_version,
      approvedConsentVersion:row.approved_consent_version,seatsBooked:row.seats_booked,routePositions:row.route_positions,
      approvedAt:row.approved_at,createdAt:row.created_at,updatedAt:row.updated_at,
    }));
  if(!rows.length) return [];
  const standing=rows.filter(row=>row.routePositions).map(row=>({row,weekdays:row.approvedScope.weekdays.filter(day=>template.weekdays.includes(day)),
    seatsBooked:row.approvedScope.seatsBooked,positions:row.routePositions}));
  for(const demand of standing) if(!recurringDemandFits(template.prepared.input.totalSeatsOffered,demand,standing.filter(other=>other.row.id!==demand.row.id)))
    throw new ConflictException('Giảm ghế vượt nhu cầu khách định kỳ đã duyệt. Hãy điều chỉnh đăng ký trước.');
  const notices:CreatedNotification[]=[];
  const [{now}]=await manager.query('SELECT clock_timestamp() AS now');
  const fingerprint=templateRouteFingerprint(template);
  for(const row of rows) {
    const old=structuredClone(row);
    const material=row.approvedScope.routeFingerprint!==fingerprint || row.approvedScope.vehicleType!==template.prepared.vehicle.vehicleType;
    const dates=recurringDates(template.weekdays,template.localTime,template.prepared.settings.minDepartureLeadMinutes,new Date(now).getTime());
    const impacted=dates.filter(date=>{
      const day=new Date(`${date}T12:00:00+07:00`).getUTCDay();
      if(!row.approvedScope.weekdays.includes(day)) return false;
      if(material) return true;
      const position=row.routePositions.pickup;
      const stop=template.prepared.schedule.stops[position.legIndex];
      const base=new Date(template.prepared.departureDate).getTime();
      const pickup=new Date(recurringDeparture(date,template.localTime).getTime()+new Date(stop.plannedDepartureTime).getTime()-base+
        template.prepared.route.legs[position.legIndex].durationSeconds*1000*Number(position.fraction));
      return !evaluateRecurringConsent(row.approvedScope,{departureWeekday:day,plannedPickupTime:pickup,costPerKm:String(template.prepared.input.costPerKm),
        seatsOffered:template.prepared.input.totalSeatsOffered,materialScopeChanged:material}).allowed;
    });
    const removed=row.approvedScope.weekdays.some(day=>!template.weekdays.includes(day));
    if(material || impacted.length) row.status=EnrollmentStatus.NEEDS_CONSENT;
    if(!material && !impacted.length && !removed && before.localTime===template.localTime && before.prepared.input.costPerKm===template.prepared.input.costPerKm) continue;
    row.version+=1;
    await manager.save(row);
    const payload={templateId:template.id,templateVersion:template.version,material,impacted,removed};
    await manager.save(RecurringTripEnrollmentChange,manager.create(RecurringTripEnrollmentChange,{
      enrollmentId:row.id,actorId:template.ownerId,clientRequestId:randomUUID(),fingerprint:enrollmentFingerprint('TEMPLATE_IMPACT',payload),
      operation:'TEMPLATE_IMPACT',beforeValues:JSON.parse(JSON.stringify(old)),afterValues:JSON.parse(JSON.stringify(row)),result:JSON.parse(JSON.stringify(row)),
    }));
    notices.push(...await delivery.persist(manager,{eventId:randomUUID(),type:RECURRING_ENROLLMENT_NOTICES.CONSENT_REQUIRED,
      recurringEnrollmentId:row.id,aggregateVersion:row.version,messages:[{recipientId:row.passengerId,title:material||impacted.length?'Lịch định kỳ cần xác nhận lại':'Mẫu lịch định kỳ đã cập nhật',
        body:material?'Tuyến hoặc loại xe đã thay đổi. Hãy xem lại đăng ký cho các đợt sau.':impacted.length?`Các ngày cần xem lại: ${impacted.join(', ')}.`:'Thứ hoặc giờ của các đợt sau đã thay đổi. Chuyến đã đăng được giữ riêng.'}]}));
  }
  return notices;
}
