import { closeEnrollmentChats } from '../../../chat/services/enrollment-chat-lifecycle';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { RecurringTripEnrollment } from '../../entities/recurring-trip-enrollment.entity';
import { RecurringTripEnrollmentChange } from '../../entities/recurring-trip-enrollment-change.entity';
import { RecurringTripEnrollmentException } from '../../entities/recurring-trip-enrollment-exception.entity';
import { EnrollmentMutation, EnrollmentStatus, RecurringCancellationPreview, RecurringCancellationResult } from '../../recurring/recurring-enrollment.types';
import { RECURRING_ENROLLMENT_NOTICES } from '../../recurring/recurring-enrollment-notices';
import { BookingCommandService } from '../booking-command.service';
import { BookingStatus } from '../../enums/booking-status.enum';
import { RecurringTripTemplate } from '../../../trips/entities/recurring-trip-template.entity';
import { CreatedNotification, NotificationDeliveryService } from '../../../notifications/services/notification-delivery.service';
import { lifecycleNotificationId } from '../../../notifications/utils/lifecycle-notification-id';
import { enrollmentFingerprint, enrollmentReplay, lockEnrollmentRequest, recordEnrollmentChange } from './recurring-enrollment-transaction';

type SkipInput=EnrollmentMutation & {fromLocalDate:string;throughLocalDate:string};
type CancelInput={enrollmentId:string;clientRequestId:string;bookingIds:string[];previewToken:string};
type ReviewedBooking=RecurringCancellationPreview['bookings'][number];

@Injectable()
export class RecurringEnrollmentCancellationService {
  constructor(private readonly db:DataSource,private readonly commands:BookingCommandService,private readonly delivery:NotificationDeliveryService) {}

  stop(actorId:string,input:EnrollmentMutation):Promise<RecurringTripEnrollment> {
    return this.restrict(actorId,input,'STOP');
  }
  skip(passengerId:string,input:SkipInput):Promise<RecurringTripEnrollment> {
    for(const day of [input.fromLocalDate,input.throughLocalDate]) {
      if(!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day)
        throw new BadRequestException('Ngày bỏ qua không hợp lệ.');
    }
    if(input.throughLocalDate<input.fromLocalDate) throw new BadRequestException('Khoảng ngày bỏ qua không hợp lệ.');
    return this.restrict(passengerId,input,'SKIP');
  }

  private async restrict(actorId:string,input:EnrollmentMutation|SkipInput,operation:'STOP'|'SKIP'):Promise<RecurringTripEnrollment> {
    const fingerprint=enrollmentFingerprint(operation,input);
    return this.safe(async()=>{
      const result=await this.db.transaction(async manager=>{
        await lockEnrollmentRequest(manager,actorId,input.clientRequestId);
        const replay=await enrollmentReplay(manager,actorId,input.clientRequestId,fingerprint);
        if(replay) return {row:replay,notices:[]};
        const {row,template}=await this.locked(manager,actorId,input.enrollmentId);
        if(operation==='SKIP' && row.passengerId!==actorId) throw new ForbiddenException('Chỉ khách sở hữu đăng ký được bỏ qua ngày.');
        if(operation==='SKIP' && row.version!==input.expectedVersion) throw new ConflictException('Đăng ký đã đổi. Hãy tải lại.');
        const before=structuredClone(row);
        const dates=operation==='SKIP' ? input as SkipInput : null;
        // STOP only removes authority. A stale UI must still be able to revoke the latest grant.
        if(operation==='STOP' && row.status!==EnrollmentStatus.STOPPED) {
          row.status=EnrollmentStatus.STOPPED;
          row.stoppedAt=new Date((await manager.query('SELECT clock_timestamp() AS now'))[0].now);
          row.stoppedBy=actorId;row.version+=1;
          await manager.save(row);
          await closeEnrollmentChats(manager, [row.id], row.stoppedAt);
        } else if(dates) {
          if([EnrollmentStatus.STOPPED,EnrollmentStatus.REJECTED].includes(row.status)) throw new ConflictException('Đăng ký đã dừng.');
          await manager.createQueryBuilder().insert().into(RecurringTripEnrollmentException).values({enrollmentId:row.id,
            fromLocalDate:dates.fromLocalDate,throughLocalDate:dates.throughLocalDate,reason:'SKIPPED',actorId}).orIgnore().execute();
          row.version+=1;await manager.save(row);
        }
        await manager.query(`UPDATE recurring_trip_enrollment_occurrences r SET released_at=clock_timestamp(),
          release_reason=$2,state='OBSOLETE',reason_code=$2,updated_at=clock_timestamp()
          FROM recurring_trip_occurrences o WHERE r.enrollment_id=$1 AND r.occurrence_id=o.id AND r.booking_id IS NULL
          AND r.released_at IS NULL AND ($3::date IS NULL OR o.local_date BETWEEN $3::date AND $4::date)`,
          [row.id,dates?'SKIPPED':'STOPPED',dates?.fromLocalDate??null,dates?.throughLocalDate??null]);
        await manager.query(`UPDATE recurring_work_outbox w SET state='OBSOLETE',lease_token=NULL,lease_until=NULL,
          result=jsonb_build_object('enrollmentId',w.enrollment_id,'occurrenceId',w.occurrence_id,'state','OBSOLETE','reasonCode',$2::text),updated_at=clock_timestamp()
          FROM recurring_trip_occurrences o WHERE w.enrollment_id=$1 AND w.occurrence_id=o.id AND w.state IN ('PENDING','RUNNING','FAILED')
          AND ($3::date IS NULL OR o.local_date BETWEEN $3::date AND $4::date)`,
          [row.id,dates?'SKIPPED':'STOPPED',dates?.fromLocalDate??null,dates?.throughLocalDate??null]);
        await recordEnrollmentChange(manager,actorId,input.clientRequestId,fingerprint,operation,before,row);
        const notices=await this.delivery.persist(manager,{eventId:randomUUID(),type:RECURRING_ENROLLMENT_NOTICES.CHANGED,
          recurringEnrollmentId:row.id,aggregateVersion:row.version,messages:[template.ownerId,row.passengerId].map(recipientId=>({recipientId,
            title:dates?'Đã bỏ qua ngày định kỳ':'Đã dừng đăng ký định kỳ',body:dates?`Bỏ qua ngày khởi hành ${dates.fromLocalDate} đến ${dates.throughLocalDate}. Đặt chỗ hiện có được giữ nguyên.`:'Không tạo thêm đặt chỗ tự động hoặc lời nhắc. Đặt chỗ hiện có được giữ nguyên.'}))});
        return {row,notices};
      });
      await this.delivery.enqueueCreated(result.notices);
      return result.row;
    });
  }

  async previewCancellation(passengerId:string,enrollmentId:string):Promise<RecurringCancellationPreview> {
    return this.safe(()=>this.db.transaction(async manager=>{
      const {row}=await this.locked(manager,passengerId,enrollmentId,true);
      const bookings=await manager.query(`SELECT b.id AS "bookingId",to_char(o.local_date,'YYYY-MM-DD') AS "localDate",
        NOT EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND e.event_type='BOARD')
          AND t.status IN ('PUBLISHED','IN_PROGRESS') AS eligible,
        CASE WHEN EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND e.event_type='BOARD') THEN 'Khách đã lên xe.'
          WHEN t.status NOT IN ('PUBLISHED','IN_PROGRESS') THEN 'Chuyến đã kết thúc.' END AS reason
        FROM bookings b JOIN trips t ON t.id=b.trip_id JOIN recurring_trip_occurrences o ON o.template_id=$2
          AND (o.current_trip_id=t.id OR EXISTS(SELECT 1 FROM recurring_trip_enrollment_occurrences r WHERE r.occurrence_id=o.id AND r.trip_id=t.id AND r.enrollment_id=$3))
        WHERE b.passenger_id=$1 AND b.status IN ('PENDING','CONFIRMED') ORDER BY b.planned_pickup_time,b.id LIMIT 101`,[passengerId,row.templateId,row.id]);
      if(bookings.length>100) throw new ConflictException('Danh sách quá dài; vui lòng hủy các đặt chỗ trước rồi tải lại.');
      const preview={enrollmentId,previewToken:randomUUID(),bookings:bookings.map(b=>({...b,...(!b.reason?{reason:undefined}:{})}))};
      await this.evidence(manager,passengerId,preview.previewToken,enrollmentId,'CANCEL_PREVIEW',preview,preview,preview.previewToken);
      return preview;
    }));
  }

  async cancelSelected(passengerId:string,input:CancelInput):Promise<RecurringCancellationResult> {
    if(!Array.isArray(input.bookingIds)||input.bookingIds.length<1||input.bookingIds.length>100||new Set(input.bookingIds).size!==input.bookingIds.length)
      throw new BadRequestException('Chọn từ 1 đến 100 đặt chỗ riêng biệt đã xem trước.');
    const normalized={...input,bookingIds:[...input.bookingIds].sort()},fingerprint=enrollmentFingerprint('CANCEL_SELECTED',normalized);
    const resultId=lifecycleNotificationId('recurring.cancel.result',input.clientRequestId);
    const prepared=await this.safe(()=>this.db.transaction(async manager=>{
      await lockEnrollmentRequest(manager,passengerId,input.clientRequestId);
      const intent=await manager.findOneBy(RecurringTripEnrollmentChange,{actorId:passengerId,clientRequestId:input.clientRequestId});
      if(intent && intent.fingerprint!==fingerprint) throw new ConflictException('Mã yêu cầu đã dùng cho nội dung khác.');
      const {row}=await this.locked(manager,passengerId,input.enrollmentId,true);
      const done=await manager.findOneBy(RecurringTripEnrollmentChange,{actorId:passengerId,clientRequestId:resultId});
      if(done) return {result:done.result as unknown as RecurringCancellationResult,version:row.version};
      const proof=await manager.findOneBy(RecurringTripEnrollmentChange,{id:input.previewToken,enrollmentId:row.id,actorId:passengerId,operation:'CANCEL_PREVIEW'});
      if(!proof) throw new ForbiddenException('Danh sách xem trước không thuộc đăng ký của bạn.');
      const reviewed=(proof.result as unknown as RecurringCancellationPreview).bookings;
      if(normalized.bookingIds.some(id=>!reviewed.some(b=>b.bookingId===id&&b.eligible))) throw new ConflictException('Chỉ được hủy đặt chỗ hợp lệ trong danh sách đã xem trước.');
      if(!intent) await this.evidence(manager,passengerId,input.clientRequestId,row.id,'CANCEL_SELECTED_INTENT',normalized,normalized,undefined,fingerprint);
      return {result:null,version:row.version};
    }));
    if(prepared.result) return prepared.result;
    // Commit revocation first. A failed/ineligible cancellation must never turn follow back on.
    await this.stop(passengerId,{enrollmentId:input.enrollmentId,expectedVersion:prepared.version,
      clientRequestId:lifecycleNotificationId('recurring.cancel.stop',input.clientRequestId)});
    const outcomes:RecurringCancellationResult['outcomes']=[];
    for(const bookingId of normalized.bookingIds) {
      try {
        await this.commands.cancel(passengerId,bookingId,'Khách hủy các chuyến định kỳ đã chọn.');
        outcomes.push({bookingId,state:'CANCELLED'});
      } catch {
        try {
          const [actual]=await this.db.query(`SELECT b.status,EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND e.event_type='BOARD') AS boarded
            FROM bookings b WHERE b.id=$1 AND b.passenger_id=$2`,[bookingId,passengerId]);
          if(!actual) outcomes.push({bookingId,state:'PRESERVED',reason:'Không tìm thấy đặt chỗ.'});
          else if(actual.status===BookingStatus.CANCELLED) outcomes.push({bookingId,state:'CANCELLED'});
          else outcomes.push({bookingId,state:'PRESERVED',reason:actual.boarded?'Khách đã lên xe.':'Đặt chỗ hiện không thể hủy. Vui lòng xem chi tiết.'});
        } catch {outcomes.push({bookingId,state:'UNAVAILABLE',reason:'Chưa xác định được kết quả. Hãy thử lại cùng yêu cầu.'});}
      }
    }
    const result={enrollmentId:input.enrollmentId,stopped:true,outcomes};
    if(outcomes.some(o=>o.state==='UNAVAILABLE')) return result;
    return this.safe(()=>this.db.transaction(async manager=>{
      await lockEnrollmentRequest(manager,passengerId,resultId);
      const previous=await manager.findOneBy(RecurringTripEnrollmentChange,{actorId:passengerId,clientRequestId:resultId});
      if(previous) return previous.result as unknown as RecurringCancellationResult;
      await this.evidence(manager,passengerId,resultId,input.enrollmentId,'CANCEL_SELECTED_RESULT',normalized,result);
      return result;
    }));
  }

  private async locked(manager:EntityManager,actorId:string,enrollmentId:string,passengerOnly=false) {
    const hint=await manager.findOneBy(RecurringTripEnrollment,{id:enrollmentId});
    if(!hint) throw new ForbiddenException('Bạn không có quyền truy cập đăng ký này.');
    const template=await manager.findOne(RecurringTripTemplate,{where:{id:hint.templateId},lock:{mode:'pessimistic_write'}});
    if(!template || (hint.passengerId!==actorId && (passengerOnly||template.ownerId!==actorId))) throw new ForbiddenException('Bạn không có quyền truy cập đăng ký này.');
    const row=await manager.findOne(RecurringTripEnrollment,{where:{id:enrollmentId},lock:{mode:'pessimistic_write'}});
    return {row,template};
  }
  private async evidence(manager:EntityManager,actorId:string,requestId:string,enrollmentId:string,operation:string,input:unknown,result:unknown,id?:string,fingerprint=enrollmentFingerprint(operation,input)) {
    await manager.save(RecurringTripEnrollmentChange,manager.create(RecurringTripEnrollmentChange,{...(id?{id}:{}),actorId,clientRequestId:requestId,enrollmentId,
      operation,fingerprint,beforeValues:null,afterValues:JSON.parse(JSON.stringify(input)),result:JSON.parse(JSON.stringify(result))}));
  }
  private async safe<T>(work:()=>Promise<T>):Promise<T> {
    try{return await work();}catch(error){if(error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Không thể cập nhật lịch định kỳ. Vui lòng thử lại cùng yêu cầu.');}
  }
}
