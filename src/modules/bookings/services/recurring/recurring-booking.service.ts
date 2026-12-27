import { ACCOUNT_LOCK_REQUESTED } from '../../../account-locks/account-lock-gate';
import { findPassengerScheduleConflict } from "../passenger-schedule";
import { ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { Booking } from '../../entities/booking.entity';
import { BookingStatus } from '../../enums/booking-status.enum';
import { RecurringTripEnrollment } from '../../entities/recurring-trip-enrollment.entity';
import { RecurringTripEnrollmentOccurrence } from '../../entities/recurring-trip-enrollment-occurrence.entity';
import { RecurringTripEnrollmentException } from '../../entities/recurring-trip-enrollment-exception.entity';
import { RecurringTripEnrollmentChange } from '../../entities/recurring-trip-enrollment-change.entity';
import { EnrollmentMode, EnrollmentMutation, EnrollmentOutcome, EnrollmentStatus, RecurringReasonCode } from '../../recurring/recurring-enrollment.types';
import { RECURRING_ENROLLMENT_NOTICES as NOTICES } from '../../recurring/recurring-enrollment-notices';
import { BookingWriterService } from '../booking-writer.service';
import { BookingRouteService } from '../booking-route.service';
import { fareSpans, confirmedSegments } from '../booking-write-data';
import { sameRecurringSpans } from './recurring-booking-authority';
import { enrollmentFingerprint, lockEnrollmentRequest } from './recurring-enrollment-transaction';
import { Trip } from '../../../trips/entities/trip.entity';
import { TripLeg } from '../../../trips/entities/trip-leg.entity';
import { RecurringTripTemplate } from '../../../trips/entities/recurring-trip-template.entity';
import { RecurringTripOccurrence } from '../../../trips/entities/recurring-trip-occurrence.entity';
import { TripStatus } from '../../../trips/enums/trip-status.enum';
import { RecurringWorkKind } from '../../../trips/recurring-work.types';
import { RecurringPriorityService } from '../../../trips/services/recurring/recurring-priority.service';
import { RecurringWorkOutboxService } from '../../../trips/services/recurring/recurring-work-outbox.service';
import { RecurringLeaseLostError } from '../../../trips/services/recurring/recurring-work-policy';
import { lockPassengerSchedule, readRecurringPriority, consumeConfirmedRecurringRights } from '../../../trips/services/recurring/recurring-priority-data';
import { availableWithPriority } from '../../../trips/engines/recurring-priority.engine';
import { evaluateRecurringConsent } from '../../engines/recurring-consent.engine';
import { CreatedNotification, NotificationDeliveryService } from '../../../notifications/services/notification-delivery.service';
import { lifecycleNotificationId } from '../../../notifications/utils/lifecycle-notification-id';
import { segmentSummary, vietnamNotificationTime } from '../../../notifications/services/notification-content';

interface Context {enrollment:RecurringTripEnrollment;right:RecurringTripEnrollmentOccurrence;occurrence:RecurringTripOccurrence;trip:Trip;now:Date}
type InvitationAction=EnrollmentMutation & {occurrenceId:string};
@Injectable()
export class RecurringBookingService {
  constructor(private readonly db:DataSource,private readonly writer:BookingWriterService,private readonly routes:BookingRouteService,
    private readonly delivery:NotificationDeliveryService,private readonly outbox:RecurringWorkOutboxService,private readonly priority:RecurringPriorityService) {}

  async process(workId:string):Promise<EnrollmentOutcome|null> {
    const saved=await this.outbox.read(workId);
    if(!saved || saved.kind!==RecurringWorkKind.PROCESS_ENROLLMENT_OCCURRENCE) throw new NotFoundException('Không tìm thấy công việc đăng ký định kỳ.');
    if(['DONE','BLOCKED','OBSOLETE'].includes(saved.state)) return saved.result as unknown as EnrollmentOutcome;
    const claimed=await this.outbox.claim(workId);
    if(!claimed) return null; // Another lease is not a completed business outcome.
    const heartbeat=setInterval(()=>{void this.outbox.renew(workId,claimed.leaseToken).catch(()=>undefined);},30000);heartbeat.unref();
    try {
      const result=await this.db.transaction(async manager=>{
        const context=await this.context(manager,claimed.work.enrollmentId,claimed.work.occurrenceId);
        let result:{outcome:EnrollmentOutcome;notices:CreatedNotification[]};
        if(!context) result={outcome:{enrollmentId:claimed.work.enrollmentId,occurrenceId:claimed.work.occurrenceId,state:'OBSOLETE',reasonCode:'STALE_VERSION'},notices:[]};
        else if(context.enrollment.consentVersion!==claimed.work.authorizationVersion)
          result={outcome:this.outcome(context,'OBSOLETE','STALE_VERSION'),notices:[]};
        else result=await this.execute(manager,context,false);
        await this.outbox.finish(manager,workId,claimed.leaseToken,result.outcome.state==='BLOCKED'?'BLOCKED':result.outcome.state==='OBSOLETE'?'OBSOLETE':'DONE',result.outcome);
        return result;
      });
      await this.delivery.enqueueCreated(result.notices);
      return result.outcome;
    } catch(error) {
      if(error instanceof RecurringLeaseLostError) return null;
      await this.outbox.fail(workId,claimed.leaseToken);
      throw error;
    } finally {clearInterval(heartbeat);}
  }

  acceptInvitation(passengerId:string,input:InvitationAction):Promise<EnrollmentOutcome> {return this.explicit(passengerId,input,false);}
  declineInvitation(passengerId:string,input:InvitationAction):Promise<EnrollmentOutcome> {return this.explicit(passengerId,input,true);}

  private async explicit(passengerId:string,input:InvitationAction,decline:boolean):Promise<EnrollmentOutcome> {
    const operation=decline?'DECLINE_OCCURRENCE':'ACCEPT_OCCURRENCE',fingerprint=enrollmentFingerprint(operation,input);
    const result=await this.db.transaction(async manager=>{
      await lockEnrollmentRequest(manager,passengerId,input.clientRequestId);
      const replay=await manager.findOneBy(RecurringTripEnrollmentChange,{actorId:passengerId,clientRequestId:input.clientRequestId});
      if(replay) {
        if(replay.fingerprint!==fingerprint) throw new ConflictException('Mã yêu cầu đã dùng cho nội dung khác.');
        return {outcome:replay.result as unknown as EnrollmentOutcome,notices:[]};
      }
      const owner=await manager.findOneBy(RecurringTripEnrollment,{id:input.enrollmentId,passengerId});
      if(!owner) throw new ForbiddenException('Bạn không có quyền truy cập đăng ký này.');
      const context=await this.context(manager,input.enrollmentId,input.occurrenceId);
      if(!context || context.enrollment.passengerId!==passengerId) throw new ForbiddenException('Chuyến chưa có suất định kỳ để xác nhận.');
      if(context.enrollment.version!==input.expectedVersion) throw new ConflictException('Đăng ký đã đổi. Hãy tải lại trước khi xác nhận.');
      const before=JSON.parse(JSON.stringify(context.right));
      let changed:{outcome:EnrollmentOutcome;notices:CreatedNotification[]};
      if(decline) {
        if(context.right.bookingId) throw new ConflictException('Chuyến đã có đặt chỗ; hãy dùng chức năng hủy đặt chỗ.');
        if(context.right.releasedAt) changed={outcome:this.outcome(context,context.right.state==='BLOCKED'?'BLOCKED':context.right.state==='OBSOLETE'?'OBSOLETE':'SKIPPED',context.right.reasonCode??'SKIPPED'),notices:[]};
        else if([EnrollmentStatus.STOPPED,EnrollmentStatus.REJECTED].includes(context.enrollment.status)) changed=await this.block(manager,context,'STOPPED',false);
        else {
          const released=await manager.query(`WITH declined AS (UPDATE recurring_trip_enrollment_occurrences
            SET state='SKIPPED',released_at=clock_timestamp(),release_reason='DECLINED',reason_code='SKIPPED',updated_at=clock_timestamp()
            WHERE id=$1 AND booking_id IS NULL AND released_at IS NULL AND priority_until>clock_timestamp() RETURNING id) SELECT * FROM declined`,[context.right.id]);
          if(!released.length) changed=await this.block(manager,context,'EXPIRED',false);
          else {
            await manager.createQueryBuilder().insert().into(RecurringTripEnrollmentException).values({enrollmentId:owner.id,fromLocalDate:context.occurrence.localDate,
              throughLocalDate:context.occurrence.localDate,reason:'DECLINED',actorId:passengerId}).orIgnore().execute();
            changed={outcome:this.outcome(context,'SKIPPED','SKIPPED'),notices:[]};
          }
        }
      } else changed=await this.execute(manager,context,true);
      const after=await manager.findOneBy(RecurringTripEnrollmentOccurrence,{id:context.right.id});
      await manager.save(RecurringTripEnrollmentChange,manager.create(RecurringTripEnrollmentChange,{enrollmentId:owner.id,actorId:passengerId,
        clientRequestId:input.clientRequestId,fingerprint,operation,beforeValues:before,afterValues:JSON.parse(JSON.stringify(after)),result:JSON.parse(JSON.stringify(changed.outcome))}));
      return changed;
    });
    await this.delivery.enqueueCreated(result.notices);
    return result.outcome;
  }

  private async context(manager:EntityManager,enrollmentId:string,occurrenceId:string):Promise<Context|null> {
    const hint=await manager.findOneBy(RecurringTripEnrollment,{id:enrollmentId});
    if(!hint) return null;
    await manager.findOne(RecurringTripTemplate,{where:{id:hint.templateId},lock:{mode:'pessimistic_write'}});
    const occurrence=await manager.findOneBy(RecurringTripOccurrence,{id:occurrenceId,templateId:hint.templateId});
    const dated=await manager.findOneBy(RecurringTripEnrollmentOccurrence,{enrollmentId,occurrenceId});
    if(!occurrence || !dated) return null;
    const trip=await manager.findOne(Trip,{where:{id:dated.tripId},lock:{mode:'pessimistic_write'}});
    await lockPassengerSchedule(manager,hint.passengerId);
    const enrollment=await manager.findOne(RecurringTripEnrollment,{where:{id:hint.id},lock:{mode:'pessimistic_write'}});
    const right=await manager.findOne(RecurringTripEnrollmentOccurrence,{where:{id:dated.id},lock:{mode:'pessimistic_write'}});
    const [{now}]=await manager.query('SELECT clock_timestamp() AS now');
    return trip?{enrollment,right,occurrence,trip,now:new Date(now)}:null;
  }

  private async execute(manager:EntityManager,c:Context,explicit:boolean):Promise<{outcome:EnrollmentOutcome;notices:CreatedNotification[]}> {
    const {right,enrollment,trip}=c;
    if(right.bookingId) {
      const booking=await manager.findOneBy(Booking,{id:right.bookingId,passengerId:enrollment.passengerId,tripId:trip.id});
      return {outcome:booking?.status===BookingStatus.CONFIRMED?this.outcome(c,'BOOKED',undefined,booking.id):this.outcome(c,'SKIPPED','EXISTING_BOOKING'),notices:[]};
    }
    if([EnrollmentStatus.STOPPED,EnrollmentStatus.REJECTED].includes(enrollment.status)) return this.block(manager,c,'STOPPED',false);
    if(trip.status!==TripStatus.PUBLISHED || c.occurrence.currentTripId!==trip.id) return this.block(manager,c,'TRIP_TERMINATED',false);
    if(right.releasedAt) return {outcome:this.outcome(c,right.state==='BLOCKED'?'BLOCKED':right.state==='OBSOLETE'?'OBSOLETE':'SKIPPED',right.reasonCode??'SKIPPED'),notices:[]};
    if(!right.priorityUntil || right.priorityUntil<=c.now || trip.departureTime<=c.now) return this.block(manager,c,'EXPIRED',false);
    const exceptions=await manager.query('SELECT id FROM recurring_trip_enrollment_exceptions WHERE enrollment_id=$1 AND $2::date BETWEEN from_local_date AND through_local_date LIMIT 1',[enrollment.id,c.occurrence.localDate]);
    if(exceptions.length) return this.block(manager,c,'SKIPPED',false);
    const existing=await manager.findOne(Booking,{where:{passengerId:enrollment.passengerId,tripId:trip.id,status:In([BookingStatus.CONFIRMED,BookingStatus.PENDING])},order:{requestedAt:'DESC'}});
    if(existing?.status===BookingStatus.CONFIRMED) {
      await consumeConfirmedRecurringRights(manager,existing.id);
      return {outcome:this.outcome(c,'BOOKED',undefined,existing.id),notices:[]};
    }
    const legs=await manager.find(TripLeg,{where:{tripId:trip.id},order:{sequenceOrder:'ASC'}}),first=right.spans[0],last=right.spans[right.spans.length-1];
    if(!first || !last || !enrollment.approvedScope) return this.block(manager,c,'CONSENT_REQUIRED');
    const scope=right.consentSnapshot;
    const selected={tripId:trip.id,pickup:scope.pickup,dropoff:scope.dropoff,pickupTripLegId:first.tripLegId,dropoffTripLegId:last.tripLegId,
      pickupFraction:first.startFraction,dropoffFraction:last.endFraction};
    let route:Awaited<ReturnType<BookingRouteService['resolve']>>;
    try {route=await this.routes.resolve(selected,manager,trip.bookingPointPolicy);} catch(error) {if(error instanceof HttpException) return this.block(manager,c,'CONSENT_REQUIRED');throw error;}
    const fare=await fareSpans(manager,route.spans),costPerKm=String(Math.max(...fare.map(row=>Number(row.costPerKm))));
    const dated={departureWeekday:new Date(`${c.occurrence.localDate}T12:00:00+07:00`).getUTCDay(),plannedPickupTime:route.pickup.plannedAt,
      costPerKm,seatsOffered:trip.totalSeatsOffered,materialScopeChanged:false};
    if(!sameRecurringSpans(right.spans,route.spans) || [scope,enrollment.scope,enrollment.approvedScope].some(s=>s.seatsBooked!==right.seatsBooked || !evaluateRecurringConsent(s,dated).allowed))
      return this.block(manager,c,'CONSENT_REQUIRED');
    const confirmed=await confirmedSegments(manager,trip.id),rights=(await readRecurringPriority(manager,[trip.id])).get(trip.id).rights;
    if(availableWithPriority(trip.totalSeatsOffered,route.spans,confirmed,rights,enrollment.passengerId)<right.seatsBooked) return this.block(manager,c,'SEATS_UNAVAILABLE');
    if(!explicit && (enrollment.mode!==EnrollmentMode.AUTO_BOOK || scope.enrollmentMode!==EnrollmentMode.AUTO_BOOK)) {
      await manager.update(RecurringTripEnrollmentOccurrence,right.id,{state:'INVITED'});
      const notices=await this.delivery.persist(manager,{eventId:lifecycleNotificationId(NOTICES.INVITED,right.id),type:NOTICES.INVITED,recurringEnrollmentId:enrollment.id,
        aggregateVersion:enrollment.consentVersion,messages:[{recipientId:enrollment.passengerId,title:'Có chuyến định kỳ mới',
          body:`${segmentSummary(scope.pickupLabel,scope.dropoffLabel,route.pickup.plannedAt,right.seatsBooked)} Suất ưu tiên đến ${vietnamNotificationTime(right.priorityUntil)}. Mở lịch để đăng ký.`}]});
      return {outcome:this.outcome(c,'INVITED'),notices};
    }
    const overlap = await findPassengerScheduleConflict(
      manager, enrollment.passengerId, trip.id, route.pickup.plannedAt, route.dropoff.plannedAt,
    );
    if (overlap) return this.block(manager, c, 'PASSENGER_SCHEDULE_CONFLICT');
    if(!existing) {
      const terminal=await manager.findOne(Booking,{where:{passengerId:enrollment.passengerId,tripId:trip.id},order:{requestedAt:'DESC'}});
      if(terminal) return this.block(manager,c,'EXISTING_BOOKING');
    }
    await this.priority.claim(manager,right.id,enrollment.passengerId);
    await manager.query('SAVEPOINT recurring_booking_write');
    try {
      const saved=existing?await this.writer.confirmRecurring(manager,enrollment.passengerId,existing.id,right.id,explicit?enrollment.passengerId:null):
        await this.writer.create(manager,enrollment.passengerId,{...selected,pickupLabel:scope.pickupLabel,dropoffLabel:scope.dropoffLabel,seatsBooked:right.seatsBooked,
          acceptedPickupTime:route.pickup.plannedAt,clientRequestId:lifecycleNotificationId('recurring.booking.request',right.id)},
          {kind:'RECURRING',enrollmentOccurrenceId:right.id,actorId:explicit?enrollment.passengerId:null});
      await manager.query('RELEASE SAVEPOINT recurring_booking_write');
      return {outcome:this.outcome(c,'BOOKED',undefined,saved.booking.id),notices:saved.notices};
    } catch(error) {
      if(!(error instanceof HttpException)) throw error;
      await manager.query('ROLLBACK TO SAVEPOINT recurring_booking_write');await manager.query('RELEASE SAVEPOINT recurring_booking_write');
      if ('code' in error && error.code === 'CONDUCT_POINTS_EXHAUSTED') return this.block(manager,c,'CONDUCT_POINTS_EXHAUSTED');
      if ('code' in error && error.code === ACCOUNT_LOCK_REQUESTED) return this.block(manager,c,'ACCOUNT_LOCK_REQUESTED');
      const [{now}]=await manager.query('SELECT clock_timestamp() AS now');
      return this.block(manager,c,new Date(now)>=right.priorityUntil?'EXPIRED':existing?'EXISTING_BOOKING':'CONSENT_REQUIRED');
    }
  }

  private outcome(c:Context,state:EnrollmentOutcome['state'],reasonCode?:RecurringReasonCode,bookingId?:string):EnrollmentOutcome {
    return {enrollmentId:c.enrollment.id,occurrenceId:c.occurrence.id,state,...reasonCode?{reasonCode}:{},...bookingId?{bookingId}:{}};
  }
  private async block(manager:EntityManager,c:Context,reason:RecurringReasonCode,notify=true):Promise<{outcome:EnrollmentOutcome;notices:CreatedNotification[]}> {
    const skipped=['EXPIRED','SKIPPED','PASSENGER_SCHEDULE_CONFLICT','EXISTING_BOOKING'].includes(reason),obsolete=['STOPPED','TRIP_TERMINATED'].includes(reason);
    const state:EnrollmentOutcome['state']=obsolete?'OBSOLETE':skipped?'SKIPPED':'BLOCKED';
    const releaseReason=reason==='CONDUCT_POINTS_EXHAUSTED'||reason==='ACCOUNT_LOCK_REQUESTED'?'SKIPPED':reason==='CONSENT_REQUIRED'||reason==='STALE_VERSION'?'CONSENT_INVALIDATED':reason;
    await manager.query(`UPDATE recurring_trip_enrollment_occurrences SET state=$2,reason_code=$3,released_at=clock_timestamp(),release_reason=$4,updated_at=clock_timestamp()
      WHERE id=$1 AND booking_id IS NULL AND released_at IS NULL`,[c.right.id,state,reason,releaseReason]);
    const notices:CreatedNotification[]=[];
    if(notify && !obsolete) {
      const text:Partial<Record<RecurringReasonCode,string>>={PASSENGER_SCHEDULE_CONFLICT:'Bạn đã có đặt chỗ xác nhận trùng giờ. Đặt chỗ hiện có được giữ nguyên.',
        SEATS_UNAVAILABLE:'Chặng này không còn đủ số chỗ đã đăng ký.',CONSENT_REQUIRED:'Thông tin chuyến nằm ngoài phạm vi đã đồng ý. Hãy xem lại lịch.',
         CONDUCT_POINTS_EXHAUSTED:'Bạn đã hết điểm tuân thủ hành khách. Xem Lịch sử vi phạm trong Tài khoản.',
         ACCOUNT_LOCK_REQUESTED:'Chuyến này hiện không nhận đặt chỗ mới.',
         EXISTING_BOOKING:'Bạn đã có yêu cầu khác cho chuyến này. Hãy xem lại đặt chỗ hiện có.',EXPIRED:'Đã hết hạn ưu tiên cho chuyến này.'};
      notices.push(...await this.delivery.persist(manager,{eventId:lifecycleNotificationId(NOTICES.SKIPPED,c.right.id),type:NOTICES.SKIPPED,
        recurringEnrollmentId:c.enrollment.id,aggregateVersion:c.enrollment.consentVersion,messages:[{recipientId:c.enrollment.passengerId,title:'Chưa đăng ký chuyến định kỳ',
          body:`Chuyến khởi hành ${vietnamNotificationTime(c.trip.departureTime)}. ${text[reason]??'Chuyến này được bỏ qua theo đăng ký của bạn.'}`}]}));
    }
    return {outcome:this.outcome(c,state,reason),notices};
  }
}
