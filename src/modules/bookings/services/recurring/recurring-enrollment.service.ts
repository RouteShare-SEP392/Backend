import { openEnrollmentChat } from '../../../chat/services/enrollment-chat-lifecycle';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { randomUUID } from 'crypto';
import { RECURRING_ENROLLMENT_NOTICES } from '../../recurring/recurring-enrollment-notices';
import { RecurringPriorityService } from '../../../trips/services/recurring/recurring-priority.service';
import { Trip } from '../../../trips/entities/trip.entity';
import { RecurringTripTemplate } from '../../../trips/entities/recurring-trip-template.entity';
import { SettingsService } from '../../../settings/services/settings.service';
import { NotificationDeliveryService, CreatedNotification } from '../../../notifications/services/notification-delivery.service';
import { RecurringTripEnrollment } from '../../entities/recurring-trip-enrollment.entity';
import { RecurringTripEnrollmentOccurrence } from '../../entities/recurring-trip-enrollment-occurrence.entity';
import { EnrollmentMode, EnrollmentStatus, EnrollmentMutation, MutationIdentity, RecurringScope } from '../../recurring/recurring-enrollment.types';
import { projectTemplateScope } from '../../../trips/services/recurring/recurring-template-scope';
import { templateRouteFingerprint } from '../../../trips/engines/recurring-template-scope.engine';
import { recurringDemandFits } from '../../engines/recurring-consent.engine';
import { enrollmentFingerprint, enrollmentReplay, lockEnrollmentRequest, recordEnrollmentChange } from './recurring-enrollment-transaction';

export interface EnrollmentRequest extends MutationIdentity {templateId:string;expectedEnrollmentVersion?:number;mode:EnrollmentMode;scope:RecurringScope}
@Injectable()
export class RecurringEnrollmentService {
  constructor(private readonly db: DataSource,private readonly settings: SettingsService,private readonly delivery: NotificationDeliveryService) {}

  async request(passengerId: string,input: EnrollmentRequest): Promise<RecurringTripEnrollment> {
    const scope=this.normalizeScope(input.scope);
    if(!Object.values(EnrollmentMode).includes(input.mode)) throw new BadRequestException('Chế độ đăng ký không hợp lệ.');
    const fingerprint=enrollmentFingerprint('REQUEST',{...input,scope});
    return this.execute(async manager => {
      await lockEnrollmentRequest(manager,passengerId,input.clientRequestId);
      const replay=await enrollmentReplay(manager,passengerId,input.clientRequestId,fingerprint);
      if(replay) return {value:replay,notices:[]};
      const template=await this.lockTemplate(manager,input.templateId);
      if(template.archivedAt) throw new ConflictException("Mẫu lịch định kỳ đã ngừng.");
      if(template.ownerId===passengerId) throw new BadRequestException('Bạn không thể đăng ký chuyến của mình.');
      if(template.version!==input.expectedVersion) throw new ConflictException('Mẫu lịch đã thay đổi. Vui lòng xem lại.');
      const visible=await manager.query(`SELECT 1 FROM recurring_trip_occurrences o JOIN trips t ON t.id=o.current_trip_id
        WHERE o.template_id=$1 AND t.status='PUBLISHED' AND t.departure_time>clock_timestamp() LIMIT 1`,[template.id]);
      if(!visible.length) throw new ForbiddenException('Lịch định kỳ chưa có chuyến đang mở đăng ký.');
      if(scope.weekdays.some(day=>!template.weekdays.includes(day))) throw new BadRequestException('Ngày đăng ký không thuộc lịch tài xế.');
      const policy=await this.settings.getAppSettings(manager);
      const positions=await projectTemplateScope(manager,template,scope,policy.maxSearchRadiusMeters);
      const active=await manager.findOne(RecurringTripEnrollment,{where:{templateId:template.id,passengerId,status:In([EnrollmentStatus.APPROVED,EnrollmentStatus.PENDING_APPROVAL,EnrollmentStatus.NEEDS_CONSENT])}});
      if(input.expectedEnrollmentVersion !== undefined) {
        if(!active || active.status !== EnrollmentStatus.PENDING_APPROVAL || active.version !== input.expectedEnrollmentVersion)
          throw new ConflictException('Đăng ký đã thay đổi. Vui lòng tải lại.');
        const before=structuredClone(active);
        active.scope={...scope,routeFingerprint:templateRouteFingerprint(template),vehicleType:template.prepared.vehicle.vehicleType};
        active.mode=input.mode;
        active.seatsBooked=scope.seatsBooked;
        active.routePositions=positions;
        active.templateVersion=template.version;
        active.version+=1;
        active.consentVersion+=1;
        await manager.save(active);
        await recordEnrollmentChange(manager,passengerId,input.clientRequestId,fingerprint,'UPDATE_REQUEST',before,active);
        return {value:active,notices:[]};
      }
      if(active) throw new ConflictException('Bạn đã có đăng ký cho lịch định kỳ này.');
      const row=manager.create(RecurringTripEnrollment,{
        templateId:template.id,passengerId,mode:input.mode,status:EnrollmentStatus.PENDING_APPROVAL,version:1,templateVersion:template.version,
        scope:{...scope,routeFingerprint:templateRouteFingerprint(template),vehicleType:template.prepared.vehicle.vehicleType},
        seatsBooked:scope.seatsBooked,consentVersion:1,approvedScope:null,approvedConsentVersion:null,routePositions:positions,
      });
      await manager.save(row);
      await recordEnrollmentChange(manager,passengerId,input.clientRequestId,fingerprint,'REQUEST',null,row);
      return {value:row,notices:await this.notice(manager,row,template,`request:${row.id}`,'Khách muốn đăng ký định kỳ','Đã gửi đăng ký định kỳ')};
    });
  }

  updateWeekdays(passengerId:string,input:EnrollmentMutation & {weekdays:number[]}) {
    const weekdays=[...new Set(input.weekdays)].sort();
    return this.change(passengerId,{...input,weekdays},'UPDATE_WEEKDAYS',async (_manager,row,template)=>{
      if(row.passengerId!==passengerId) throw new ForbiddenException('Bạn không sở hữu đăng ký này.');
      if(row.status!==EnrollmentStatus.APPROVED || template.archivedAt)
        throw new ConflictException('Đăng ký không còn hiệu lực.');
      if(!weekdays.length || weekdays.some(day=>!template.weekdays.includes(day)))
        throw new BadRequestException('Chọn ít nhất một thứ tài xế đang chạy.');
      row.pendingWeekdays=weekdays;
    });
  }
  approve(driverId: string,input: EnrollmentMutation): Promise<RecurringTripEnrollment> {
    return this.change(driverId,input,'APPROVE',async (manager,row,template) => {
      if(template.ownerId!==driverId) throw new ForbiddenException('Chỉ tài xế sở hữu lịch được duyệt.');
      const revision=row.status===EnrollmentStatus.APPROVED && row.pendingWeekdays;
      if(revision) {
        if(revision.some(day=>!template.weekdays.includes(day))) throw new ConflictException('Mẫu lịch đã thay đổi. Vui lòng tải lại.');
        row.scope={...row.scope,weekdays:revision};
        row.pendingWeekdays=null;
      }
      if(!revision && ![EnrollmentStatus.PENDING_APPROVAL,EnrollmentStatus.NEEDS_CONSENT].includes(row.status)) throw new ConflictException('Đăng ký không còn chờ duyệt.');
      if(row.scope.routeFingerprint!==templateRouteFingerprint(template) || row.scope.vehicleType!==template.prepared.vehicle.vehicleType)
        throw new ConflictException('Chặng hoặc xe đã thay đổi; khách cần xác nhận lại.');
      const policy=await this.settings.getAppSettings(manager);
      row.routePositions=await projectTemplateScope(manager,template,row.scope,policy.maxSearchRadiusMeters);
      const approved=await manager.find(RecurringTripEnrollment,{where:{templateId:template.id,status:In([EnrollmentStatus.APPROVED,EnrollmentStatus.NEEDS_CONSENT])}});
      if(!recurringDemandFits(template.prepared.input.totalSeatsOffered,{weekdays:row.scope.weekdays,seatsBooked:row.seatsBooked,positions:row.routePositions},
        approved.filter(item=>item.id!==row.id && item.approvedScope && item.routePositions).map(item=>({weekdays:item.approvedScope.weekdays.filter(day=>template.weekdays.includes(day)),seatsBooked:item.seatsBooked,positions:item.routePositions}))))
        throw new ConflictException('Số khách định kỳ vượt ghế trên chặng trùng nhau.');
      row.approvedScope=structuredClone(row.scope);row.approvedConsentVersion=row.consentVersion;
      row.status=EnrollmentStatus.APPROVED;row.approvedAt=revision ? row.approvedAt : await this.now(manager);row.templateVersion=template.version;
    });
  }
  reject(driverId: string,input: EnrollmentMutation & {explanation?:string}): Promise<RecurringTripEnrollment> {
    if(input.explanation && input.explanation.trim().length>200) throw new BadRequestException('Lý do tối đa 200 ký tự.');
    return this.change(driverId,input,'REJECT',async (_manager,row,template) => {
      if(template.ownerId!==driverId) throw new ForbiddenException('Chỉ tài xế sở hữu lịch được từ chối.');
      if(row.status===EnrollmentStatus.APPROVED && row.pendingWeekdays) { row.pendingWeekdays=null; return; }
      if(row.status!==EnrollmentStatus.PENDING_APPROVAL) throw new ConflictException('Đăng ký không còn chờ duyệt.');
      row.status=EnrollmentStatus.REJECTED;
    });
  }
  changeMode(passengerId: string,input: EnrollmentMutation & {mode:EnrollmentMode}): Promise<RecurringTripEnrollment> {
    if(!Object.values(EnrollmentMode).includes(input.mode)) throw new BadRequestException('Chế độ đăng ký không hợp lệ.');
    return this.change(passengerId,input,'MODE',async (_manager,row) => {
      if(row.passengerId!==passengerId) throw new ForbiddenException('Bạn không sở hữu đăng ký này.');
      if([EnrollmentStatus.STOPPED,EnrollmentStatus.REJECTED].includes(row.status)) throw new ConflictException('Đăng ký đã dừng.');
      row.mode=input.mode;
    });
  }
  reconsent(passengerId: string,input: EnrollmentMutation & {scope:RecurringScope}): Promise<RecurringTripEnrollment> {
    const scope=this.normalizeScope(input.scope);
    return this.change(passengerId,{...input,scope},'CONSENT',async (manager,row,template) => {
      if(row.passengerId!==passengerId) throw new ForbiddenException('Bạn không sở hữu đăng ký này.');
      if([EnrollmentStatus.STOPPED,EnrollmentStatus.REJECTED].includes(row.status)) throw new ConflictException('Đăng ký đã dừng.');
      if(scope.weekdays.some(day=>!template.weekdays.includes(day))) throw new BadRequestException('Ngày đăng ký không thuộc lịch tài xế.');
      const policy=await this.settings.getAppSettings(manager);
      const positions=await projectTemplateScope(manager,template,scope,policy.maxSearchRadiusMeters);
      const approved=row.approvedScope;
      const sameApprovedInterval=approved && approved.routeFingerprint===templateRouteFingerprint(template) && approved.vehicleType===template.prepared.vehicle.vehicleType &&
        approved.seatsBooked===scope.seatsBooked && scope.weekdays.every(day=>approved.weekdays.includes(day)) &&
        approved.pickup.latitude===scope.pickup.latitude && approved.pickup.longitude===scope.pickup.longitude &&
        approved.dropoff.latitude===scope.dropoff.latitude && approved.dropoff.longitude===scope.dropoff.longitude;
      row.scope={...scope,routeFingerprint:templateRouteFingerprint(template),vehicleType:template.prepared.vehicle.vehicleType};
      row.routePositions=positions;row.seatsBooked=scope.seatsBooked;row.consentVersion+=1;row.templateVersion=template.version;
      row.status=sameApprovedInterval ? EnrollmentStatus.APPROVED : EnrollmentStatus.PENDING_APPROVAL;
      if(sameApprovedInterval) {row.approvedScope=structuredClone(row.scope);row.approvedConsentVersion=row.consentVersion;}
    });
  }

  private async change<T extends EnrollmentMutation>(actorId:string,input:T,operation:string,
    apply:(manager:EntityManager,row:RecurringTripEnrollment,template:RecurringTripTemplate)=>Promise<void>):Promise<RecurringTripEnrollment> {
    const fingerprint=enrollmentFingerprint(operation,input);
    return this.execute(async manager=>{
      await lockEnrollmentRequest(manager,actorId,input.clientRequestId);
      const replay=await enrollmentReplay(manager,actorId,input.clientRequestId,fingerprint);
      if(replay) return {value:replay,notices:[]};
      const hint=await manager.findOneBy(RecurringTripEnrollment,{id:input.enrollmentId});
      if(!hint) throw new ForbiddenException('Bạn không có quyền truy cập đăng ký này.');
      const template=await this.lockTemplate(manager,hint.templateId);
      if(hint.passengerId!==actorId && template.ownerId!==actorId) throw new ForbiddenException('Bạn không có quyền truy cập đăng ký này.');
      const row=await manager.findOne(RecurringTripEnrollment,{where:{id:hint.id},lock:{mode:'pessimistic_write'}});
      if(row.version!==input.expectedVersion) throw new ConflictException('Đăng ký đã thay đổi. Vui lòng tải lại.');
      const before=structuredClone(row);
      await apply(manager,row,template);
      row.version+=1;
      await manager.save(row);
      if (operation === 'APPROVE' && row.approvedAt) await openEnrollmentChat(manager, row.id, row.approvedAt);
      if(operation==='APPROVE' && before.pendingWeekdays) {
        await manager.query(`UPDATE recurring_trip_enrollment_occurrences r
          SET released_at=clock_timestamp(),release_reason='CONSENT_INVALIDATED',state='OBSOLETE',updated_at=clock_timestamp()
          FROM recurring_trip_occurrences o WHERE r.occurrence_id=o.id AND r.enrollment_id=$1
          AND r.booking_id IS NULL AND r.released_at IS NULL AND NOT (EXTRACT(DOW FROM o.local_date)::int=ANY($2::int[]))`,[row.id,row.scope.weekdays]);
      }
      if(operation==='APPROVE' && (before.pendingWeekdays || row.mode===EnrollmentMode.AUTO_BOOK)) {
        const upcoming: { id:string; tripId:string }[] = await manager.query(`SELECT o.id,t.id AS "tripId"
          FROM recurring_trip_occurrences o JOIN trips t ON t.id=o.current_trip_id
          WHERE o.template_id=$1 AND t.status='PUBLISHED' AND t.departure_time>clock_timestamp()
            AND EXTRACT(DOW FROM o.local_date)::int=ANY($2::int[])
          ORDER BY t.departure_time,t.id`,[template.id,before.pendingWeekdays ? row.scope.weekdays.filter(day=>!before.scope.weekdays.includes(day)) : row.scope.weekdays]);
        const priority=new RecurringPriorityService();
        const policy=await this.settings.getAppSettings(manager);
        for(const occurrence of upcoming) {
          const trip=await manager.findOneByOrFail(Trip,{id:occurrence.tripId});
          await priority.initialize(manager,trip,occurrence.id,row.approvedAt,policy,row.id);
        }
      }
      await recordEnrollmentChange(manager,actorId,input.clientRequestId,fingerprint,operation,before,row,
        operation==='REJECT' && 'explanation' in input && typeof input.explanation==='string'?{explanation:input.explanation.trim()}:undefined);
      if(operation==='CONSENT') await manager.query(`UPDATE recurring_trip_enrollment_occurrences SET released_at=clock_timestamp(),release_reason='CONSENT_INVALIDATED',state='OBSOLETE',updated_at=clock_timestamp()
        WHERE enrollment_id=$1 AND released_at IS NULL AND booking_id IS NULL`,[row.id]);
      return {value:row,notices:await this.notice(manager,row,template,`change:${row.id}:${row.version}`,'Đăng ký định kỳ đã cập nhật','Đăng ký định kỳ đã cập nhật')};
    });
  }
  private normalizeScope(scope:RecurringScope):RecurringScope {
    if(!scope || !Array.isArray(scope.weekdays) || scope.weekdays.length<1 || scope.weekdays.length>7 || new Set(scope.weekdays).size!==scope.weekdays.length ||
      scope.weekdays.some(day=>!Number.isInteger(day)||day<0||day>6) || !Number.isInteger(scope.seatsBooked) || scope.seatsBooked<1 || scope.seatsBooked>4 ||
      !scope.pickupLabel?.trim() || !scope.dropoffLabel?.trim() || typeof scope.maxCostPerKm!=='string' || !/^\d+(?:\.\d{1,2})?$/.test(scope.maxCostPerKm) ||
      !Number.isFinite(Number(scope.maxCostPerKm)) || Number(scope.maxCostPerKm)<=0 ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(scope.pickupWindowStart) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(scope.pickupWindowEnd))
      throw new BadRequestException('Phạm vi đăng ký định kỳ không hợp lệ.');
    for(const point of [scope.pickup,scope.dropoff]) if(!point || !Number.isFinite(point.latitude)||!Number.isFinite(point.longitude)||Math.abs(point.latitude)>90||Math.abs(point.longitude)>180)
      throw new BadRequestException('Điểm đón trả không hợp lệ.');
    return {weekdays:[...scope.weekdays].sort(),seatsBooked:scope.seatsBooked,pickup:{latitude:scope.pickup.latitude,longitude:scope.pickup.longitude},
      dropoff:{latitude:scope.dropoff.latitude,longitude:scope.dropoff.longitude},pickupLabel:scope.pickupLabel.trim(),dropoffLabel:scope.dropoffLabel.trim(),
      pickupWindowStart:scope.pickupWindowStart,pickupWindowEnd:scope.pickupWindowEnd,maxCostPerKm:Number(scope.maxCostPerKm).toFixed(2)};
  }
  private async lockTemplate(manager:EntityManager,id:string):Promise<RecurringTripTemplate> {
    const row=await manager.findOne(RecurringTripTemplate,{where:{id},lock:{mode:'pessimistic_write'}});
    if(!row) throw new ForbiddenException('Bạn không có quyền truy cập lịch định kỳ.');
    return row;
  }
  private async now(manager:EntityManager):Promise<Date> {return new Date((await manager.query('SELECT clock_timestamp() AS now'))[0].now);}
  private notice(manager:EntityManager,row:RecurringTripEnrollment,template:RecurringTripTemplate,eventId:string,driverTitle:string,passengerTitle:string) {
    return this.delivery.persist(manager,{eventId:randomUUID(),type:RECURRING_ENROLLMENT_NOTICES.CHANGED,
      recurringEnrollmentId:row.id,aggregateVersion:row.version,messages:[
        {recipientId:template.ownerId,title:driverTitle,body:`${row.scope.pickupLabel} → ${row.scope.dropoffLabel} · ${row.seatsBooked} chỗ.`},
        {recipientId:row.passengerId,title:passengerTitle,body:`${row.scope.pickupLabel} → ${row.scope.dropoffLabel} · ${row.seatsBooked} chỗ.`},
      ]});
  }
  private async execute<T>(work:(manager:EntityManager)=>Promise<{value:T;notices:CreatedNotification[]}>):Promise<T> {
    try {
      const result=await this.db.transaction(work);
      await this.delivery.enqueueCreated(result.notices);
      return result.value;
    } catch(error) {
      if(error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Không thể cập nhật đăng ký định kỳ. Vui lòng thử lại cùng yêu cầu.');
    }
  }
}
