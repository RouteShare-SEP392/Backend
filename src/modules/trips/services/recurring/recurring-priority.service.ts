import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { EntityManager, In } from 'typeorm';
import { Trip } from '../../entities/trip.entity';
import { TripLeg } from '../../entities/trip-leg.entity';
import { TripStatus } from '../../enums/trip-status.enum';
import { RecurringTripOccurrence } from '../../entities/recurring-trip-occurrence.entity';
import { RecurringTripTemplate } from '../../entities/recurring-trip-template.entity';
import { RecurringWorkOutbox } from '../../entities/recurring-work-outbox.entity';
import { RecurringWorkKind } from '../../recurring-work.types';
import { RecurringTripEnrollment } from '../../../bookings/entities/recurring-trip-enrollment.entity';
import { RecurringTripEnrollmentOccurrence } from '../../../bookings/entities/recurring-trip-enrollment-occurrence.entity';
import { EnrollmentStatus } from '../../../bookings/recurring/recurring-enrollment.types';
import { evaluateRecurringConsent } from '../../../bookings/engines/recurring-consent.engine';
import { buildLegSpans } from '../../../bookings/engines/seat-capacity.engine';
import { confirmedSegments } from '../../../bookings/services/booking-write-data';
import { AppSettings } from '../../../settings/dto/app-settings.dto';
import { PriorityAdmission, PriorityReleaseReason, PriorityRight } from '../../recurring-priority.types';
import { templateRouteFingerprint } from '../../engines/recurring-template-scope.engine';
import { availableWithPriority } from '../../engines/recurring-priority.engine';
import { BookingPointPolicy } from '../../enums/booking-point-policy.enum';
import { projectPublishedBoundaries, projectSavedPositions, SavedPositionRequest } from '../search/trip-route-position-query';
import { readRecurringPriority } from './recurring-priority-data';

@Injectable()
export class RecurringPriorityService {
  async initialize(manager:EntityManager,trip:Trip,occurrenceId:string,publishedAt:Date,policy:AppSettings, approvedEnrollmentId?:string):Promise<void> {
    const occurrence=await manager.findOneBy(RecurringTripOccurrence,{id:occurrenceId});
    if(!occurrence || occurrence.currentTripId!==trip.id) throw new ConflictException('Lần chạy định kỳ không khớp chuyến.');
    const template=await manager.findOne(RecurringTripTemplate,{where:{id:occurrence.templateId},lock:{mode:'pessimistic_write'}});
    const current=await manager.findOne(Trip,{where:{id:trip.id},lock:{mode:'pessimistic_write'}});
    if(!template || !current || current.driverId!==template.ownerId) throw new ConflictException('Chuyến không thuộc mẫu định kỳ.');
    if(current.status!==TripStatus.PUBLISHED) return;
    const publication=new Date(occurrence.publishedAt??current.createdAt??publishedAt);
    const rows=(await manager.find(RecurringTripEnrollment,{where:{templateId:template.id,status:In([EnrollmentStatus.APPROVED,EnrollmentStatus.NEEDS_CONSENT,EnrollmentStatus.PENDING_APPROVAL])},order:{id:'ASC'}}))
      .filter(row=>row.approvedScope && row.approvedAt && (approvedEnrollmentId ? row.id===approvedEnrollmentId : row.approvedAt<=publication && row.createdAt<=publication));
    const weekday=new Date(`${occurrence.localDate}T12:00:00+07:00`).getUTCDay();
    const selected=rows.filter(row=>row.approvedScope.weekdays.includes(weekday) && row.scope.weekdays.includes(weekday));
    if(!selected.length) return;
    const legs=await manager.find(TripLeg,{where:{tripId:current.id},order:{sequenceOrder:'ASC'}});
    const exceptions=await manager.query(`SELECT enrollment_id FROM recurring_trip_enrollment_exceptions
      WHERE enrollment_id=ANY($1::uuid[]) AND $2::date BETWEEN from_local_date AND through_local_date`,[selected.map(row=>row.id),occurrence.localDate]);
    const confirmed=await confirmedSegments(manager,current.id),priorities=await readRecurringPriority(manager,[current.id]);
    const skipped=new Set(exceptions.map(row=>row.enrollment_id));
    const routeFingerprint=templateRouteFingerprint(template);
    const requests:SavedPositionRequest[]=[];
    for(const row of selected) if(row.routePositions) {
      const a=legs.find(leg=>leg.sequenceOrder===row.routePositions.pickup.legIndex), b=legs.find(leg=>leg.sequenceOrder===row.routePositions.dropoff.legIndex);
      if(a && b) requests.push(
        {key:`${row.id}:pickup`,legId:a.id,hint:row.routePositions.pickup.fraction,...row.approvedScope.pickup},
        {key:`${row.id}:dropoff`,legId:b.id,hint:row.routePositions.dropoff.fraction,...row.approvedScope.dropoff});
    }
    const positions=current.bookingPointPolicy===BookingPointPolicy.PUBLISHED_STOPS_V1
      ? await projectPublishedBoundaries(manager,current.id,requests)
      : await projectSavedPositions(manager,current.id,requests,policy.maxSearchRadiusMeters);
    const active:PriorityRight[]=[...(priorities.get(current.id)?.rights??[])];
    const [{now}]=await manager.query('SELECT clock_timestamp() AS now');
    const until=new Date(Math.min((approvedEnrollmentId ? new Date(now).getTime() : publication.getTime())+policy.recurringPassengerPriorityMinutes*60000,current.departureTime.getTime()));
    const dated:RecurringTripEnrollmentOccurrence[]=[];
    for(const row of selected) {
      const pickup=positions.get(`${row.id}:pickup`), dropoff=positions.get(`${row.id}:dropoff`), scope=row.approvedScope;
      const entry=manager.create(RecurringTripEnrollmentOccurrence,{id:randomUUID(),enrollmentId:row.id,occurrenceId:occurrence.id,templateId:template.id,
        tripId:current.id,passengerId:row.passengerId,seatsBooked:scope.seatsBooked,spans:[],consentSnapshot:{...scope,enrollmentMode:row.mode},priorityUntil:until,state:'READY'});
      const material=scope.routeFingerprint!==routeFingerprint || scope.vehicleType!==template.prepared.vehicle.vehicleType ||
        row.scope.seatsBooked!==scope.seatsBooked || row.scope.pickup.latitude!==scope.pickup.latitude || row.scope.pickup.longitude!==scope.pickup.longitude ||
        row.scope.dropoff.latitude!==scope.dropoff.latitude || row.scope.dropoff.longitude!==scope.dropoff.longitude;
      let valid=!!pickup && !!dropoff && !material;
      if(valid) {
        try {entry.spans=buildLegSpans(pickup,dropoff,legs);} catch(error) {if(error instanceof BadRequestException) valid=false;else throw error;}
        const date={departureWeekday:weekday,plannedPickupTime:pickup.plannedAt,costPerKm:String(template.prepared.input.costPerKm),seatsOffered:current.totalSeatsOffered,materialScopeChanged:material};
        valid=valid && evaluateRecurringConsent(scope,date).allowed && evaluateRecurringConsent(row.scope,date).allowed;
      }
      if(skipped.has(row.id)) {entry.state='SKIPPED';entry.reasonCode='SKIPPED';entry.releaseReason='SKIPPED';}
      else if(!valid) {entry.state='BLOCKED';entry.reasonCode='CONSENT_REQUIRED';entry.releaseReason='CONSENT_INVALIDATED';}
      else if(until<=new Date(now)) {entry.state='SKIPPED';entry.reasonCode='EXPIRED';entry.releaseReason='EXPIRED';}
      else if(availableWithPriority(current.totalSeatsOffered,entry.spans,confirmed,active,row.passengerId)<scope.seatsBooked) {
        entry.state='BLOCKED';entry.reasonCode='SEATS_UNAVAILABLE';entry.releaseReason='SEATS_UNAVAILABLE';
      }
      if(entry.releaseReason) {entry.releasedAt=new Date(now);entry.priorityUntil=null;}
      else active.push({id:entry.id,passengerId:row.passengerId,spans:entry.spans,seatsBooked:entry.seatsBooked,priorityUntil:until});
      dated.push(entry);
    }
    const inserted=await manager.createQueryBuilder().insert().into(RecurringTripEnrollmentOccurrence).values(dated).orIgnore()
      .returning(['id','enrollmentId','state']).execute();
    const work=inserted.raw.filter(row=>row.state!=='SKIPPED').map(raw=>{
      const enrollment=selected.find(row=>row.id===raw.enrollment_id);
      return manager.create(RecurringWorkOutbox,{operationKey:`enrollment-occurrence:${raw.id}:consent:${enrollment.consentVersion}`,
        kind:RecurringWorkKind.PROCESS_ENROLLMENT_OCCURRENCE,templateId:template.id,templateVersion:template.version,
        authorizationVersion:enrollment.consentVersion,enrollmentId:enrollment.id,occurrenceId:occurrence.id,dates:[occurrence.localDate],dueAt:publication});
    });
    if(work.length) await manager.createQueryBuilder().insert().into(RecurringWorkOutbox).values(work).orIgnore().execute();
  }

  readForTrips(manager:EntityManager,tripIds:string[],_claimantId?:string):Promise<Map<string,PriorityAdmission>> {return readRecurringPriority(manager,tripIds);}
  async claim(manager:EntityManager,id:string,passengerId:string):Promise<void> {
    const rows=await manager.query(`SELECT r.id FROM recurring_trip_enrollment_occurrences r
      JOIN recurring_trip_enrollments e ON e.id=r.enrollment_id JOIN trips t ON t.id=r.trip_id
      WHERE r.id=$1 AND r.passenger_id=$2 AND r.released_at IS NULL AND r.priority_until>clock_timestamp()
      AND r.booking_id IS NULL AND t.status='PUBLISHED' AND t.departure_time>clock_timestamp()
      AND e.status NOT IN ('STOPPED','REJECTED') FOR UPDATE OF r`,[id,passengerId]);
    if(!rows.length) throw new ConflictException('Suất ưu tiên đã hết hạn hoặc đăng ký đã dừng.');
    // Caller writes the actual booking and consumes the right in the same transaction.
  }
  async release(manager:EntityManager,ids:string[],reason:PriorityReleaseReason):Promise<void> {
    if(!ids.length) return;
    await manager.query(`UPDATE recurring_trip_enrollment_occurrences SET released_at=clock_timestamp(),release_reason=$2,state='OBSOLETE',updated_at=clock_timestamp()
      WHERE id=ANY($1::uuid[]) AND released_at IS NULL AND booking_id IS NULL`,[ids,reason]);
  }
}
