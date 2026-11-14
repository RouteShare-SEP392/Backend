import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { RecurringTripsService } from './recurring-trips.service';
import { TripPublicationService } from '../publication/trip-publication.service';
import { SettingsService } from '../../../settings/services/settings.service';
import { RecurringWorkOutboxService } from './recurring-work-outbox.service';
import { RecurringWorkDispatcherService } from './recurring-work-dispatcher.service';
import { NotificationDeliveryService, CreatedNotification } from '../../../notifications/services/notification-delivery.service';
import { lifecycleNotificationId } from '../../../notifications/utils/lifecycle-notification-id';
import { RecurringTripTemplate } from '../../entities/recurring-trip-template.entity';
import { RecurringTripTemplateChange } from '../../entities/recurring-trip-template-change.entity';
import { RecurringTripBatch } from '../../entities/recurring-trip-batch.entity';
import { RecurringTripOccurrence } from '../../entities/recurring-trip-occurrence.entity';
import { RecurringWorkOutbox } from '../../entities/recurring-work-outbox.entity';
import { Trip } from '../../entities/trip.entity';
import { PublicationMode, RecurringWorkKind } from '../../recurring-work.types';
import { recurringTemplateFingerprint } from '../../engines/recurring-template-fingerprint';
import { recurringDates, recurringDeparture, rebasePreparedTrip } from '../../engines/recurring-trip.engine';
import { nextRecurringCheck, adjustedRecurringCheck, publicationReminderDue } from '../../engines/recurring-check.engine';
import { RecurringTemplateView, RecurringBatchResult } from '../../dto/recurring-trips.dto';
import { RecurringLeaseLostError } from './recurring-work-policy';

interface ModeInput {templateId:string;clientRequestId:string;expectedVersion:number;mode:PublicationMode}
export interface AutomationOutcome {state:'PUBLISHED'|'BLOCKED'|'OBSOLETE'|'NOOP'|'REMINDED';tripIds:string[];reasonCode?:string;batchId?:string;outcomes?:RecurringBatchResult['outcomes']}
export const RECURRING_PUBLICATION_NOTICES={REMINDER:'recurring.publication.reminder',PUBLISHED:'recurring.publication.published',BLOCKED:'recurring.publication.blocked'} as const;

@Injectable()
export class RecurringAutomationService {
  constructor(private readonly db:DataSource,private readonly recurring:RecurringTripsService,private readonly publication:TripPublicationService,
    private readonly settings:SettingsService,private readonly outbox:RecurringWorkOutboxService,private readonly dispatcher:RecurringWorkDispatcherService,
    private readonly delivery:NotificationDeliveryService) {}

  async setMode(driverId:string,input:ModeInput):Promise<RecurringTemplateView> {
    if(!Object.values(PublicationMode).includes(input.mode)) throw new BadRequestException('Chế độ đăng lịch không hợp lệ.');
    const fingerprint=recurringTemplateFingerprint({operation:'AUTOMATION',...input,clientRequestId:undefined});
    try {
      return await this.db.transaction(async manager=>{
        await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`recurring-template:${driverId}:${input.clientRequestId}`]);
        const replay=await manager.findOneBy(RecurringTripTemplateChange,{ownerId:driverId,clientRequestId:input.clientRequestId});
        if(replay) {if(replay.fingerprint!==fingerprint) throw new ConflictException('Mã yêu cầu đã dùng cho thay đổi khác.');return replay.result;}
        const template=await manager.findOne(RecurringTripTemplate,{where:{id:input.templateId,ownerId:driverId},lock:{mode:'pessimistic_write'}});
        if(!template || template.archivedAt) throw new ForbiddenException('Bạn không sở hữu lịch định kỳ này.');
        if(input.mode===PublicationMode.AUTOMATIC && template.version!==input.expectedVersion) throw new ConflictException('Lịch đã đổi. Hãy xem lại trước khi bật tự động.');
        const [{confirmed}]=await manager.query("SELECT EXISTS(SELECT 1 FROM recurring_trip_batches WHERE template_id=$1 AND state='PUBLISHED' AND jsonb_array_length(trip_ids)>0) AS confirmed",[template.id]);
        if(input.mode===PublicationMode.AUTOMATIC && !confirmed) throw new ConflictException('Cần xác nhận đăng đợt đầu trước khi bật tự động.');
        const before={...this.view(template),prepared:template.prepared,automationAuthorizationVersion:template.automationAuthorizationVersion};
        const policy=await this.settings.getAppSettings(manager),now=await this.now(manager);
        if(input.mode===PublicationMode.AUTOMATIC) {
          const date=recurringDates(template.weekdays,template.localTime,policy.minDepartureLeadMinutes,now.getTime())[0];
          const existing=await manager.findOneBy(RecurringTripOccurrence,{templateId:template.id,localDate:date});
          await this.publication.assertReady(manager,driverId,rebasePreparedTrip(template.prepared,recurringDeparture(date,template.localTime)),existing?.currentTripId,policy);
        }
        template.publicationMode=input.mode;template.automationAuthorizationVersion+=1;
        template.automationAuthorizedAt=input.mode===PublicationMode.AUTOMATIC?now:null;
        template.version+=1;template.nextCheckAt=confirmed?nextRecurringCheck(policy.recurringDriverCheckLocalTime,now):null;
        await manager.save(template);
        await manager.query(`UPDATE recurring_work_outbox SET state='OBSOLETE',lease_token=NULL,lease_until=NULL,
          result='{"state":"OBSOLETE","tripIds":[],"reasonCode":"AUTHORIZATION_CHANGED"}'::jsonb,updated_at=clock_timestamp()
          WHERE template_id=$1 AND kind IN ('GENERATE_BATCH','SEND_PUBLICATION_REMINDER') AND state IN ('PENDING','RUNNING','FAILED')`,[template.id]);
        const result=this.view(template);
        await manager.save(RecurringTripTemplateChange,manager.create(RecurringTripTemplateChange,{ownerId:driverId,templateId:template.id,
          clientRequestId:input.clientRequestId,fingerprint,operation:'AUTOMATION',beforeValues:before,
          afterValues:{...result,prepared:template.prepared,automationAuthorizationVersion:template.automationAuthorizationVersion} as never,result}));
        return result;
      });
    } catch(error) {if(error instanceof HttpException) throw error;throw new ServiceUnavailableException('Không thể cập nhật tự động đăng lịch. Hãy thử lại cùng yêu cầu.');}
  }

  async archive(driverId: string, input: Omit<ModeInput, 'mode'>): Promise<RecurringTemplateView> {
    const fingerprint = recurringTemplateFingerprint({ operation: 'ARCHIVE', ...input, clientRequestId: undefined });
    const { result, notices } = await this.db.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [`recurring-template:${driverId}:${input.clientRequestId}`]);
      const replay = await manager.findOneBy(RecurringTripTemplateChange, {
        ownerId: driverId, clientRequestId: input.clientRequestId,
      });
      if (replay) {
        if (replay.fingerprint !== fingerprint) throw new ConflictException('Mã yêu cầu đã dùng cho thay đổi khác.');
        return { result: replay.result, notices: [] };
      }
      const template = await manager.findOne(RecurringTripTemplate, {
        where: { id: input.templateId, ownerId: driverId }, lock: { mode: 'pessimistic_write' },
      });
      if (!template) throw new ForbiddenException('Bạn không sở hữu lịch định kỳ này.');
      if (template.archivedAt) return { result: this.view(template), notices: [] };
      if (template.version !== input.expectedVersion) throw new ConflictException('Mẫu lịch đã thay đổi. Vui lòng xem lại.');

      const before = { ...this.view(template), prepared: template.prepared, archivedAt: null };
      template.archivedAt = await this.now(manager);
      template.nextCheckAt = null;
      template.automationAuthorizedAt = null;
      template.automationAuthorizationVersion += 1;
      template.version += 1;
      await manager.save(template);
      await manager.query(`UPDATE recurring_work_outbox SET state='OBSOLETE', lease_token=NULL, lease_until=NULL,
        result='{"state":"OBSOLETE","tripIds":[],"reasonCode":"TEMPLATE_ARCHIVED"}'::jsonb, updated_at=clock_timestamp()
        WHERE template_id=$1 AND state IN ('PENDING','RUNNING','FAILED')`, [template.id]);
      const followers: { passengerId: string }[] = await manager.query(`
        WITH stopped AS (
          UPDATE recurring_trip_enrollments SET status='STOPPED', stopped_at=$2, stopped_by=$3,
            version=version+1, updated_at=$2
          WHERE template_id=$1 AND status IN ('PENDING_APPROVAL','APPROVED','NEEDS_CONSENT')
          RETURNING passenger_id
        ) SELECT DISTINCT passenger_id AS "passengerId" FROM stopped`, [template.id, template.archivedAt, driverId]);
      await manager.query(`UPDATE recurring_trip_enrollment_occurrences
        SET released_at=$2, release_reason='STOPPED', state='OBSOLETE', reason_code='STOPPED', updated_at=$2
        WHERE template_id=$1 AND booking_id IS NULL AND released_at IS NULL`, [template.id, template.archivedAt]);
      const result = this.view(template);
      const afterValues = { ...result, prepared: template.prepared, archivedAt: template.archivedAt };
      await manager.save(RecurringTripTemplateChange, manager.create(RecurringTripTemplateChange, {
        ownerId: driverId, templateId: template.id, clientRequestId: input.clientRequestId,
        fingerprint, operation: 'ARCHIVE', beforeValues: before, afterValues, result,
      }));
      const type = 'recurring.template.archived';
      const notices = followers.length ? await this.delivery.persist(manager, {
        eventId: lifecycleNotificationId(type, template.id), type, recurringTemplateId: template.id,
        aggregateVersion: template.version,
        messages: followers.map(({ passengerId }) => ({
          recipientId: passengerId, title: 'Mẫu lịch định kỳ đã ngừng',
          body: `Tài xế đã ngừng mẫu ${result.originName} → ${result.destinationName}. Các đặt chỗ đã tạo vẫn được giữ.`,
        })),
      }) : [];
      return { result, notices };
    });
    await this.delivery.enqueueCreated(notices);
    return result;
  }

  async scheduleDue():Promise<string[]> {
    const clock=await this.settings.getAppSettings();
    const candidates=await this.db.query(`SELECT t.id FROM recurring_trip_templates t WHERE t.archived_at IS NULL AND
      EXISTS(SELECT 1 FROM recurring_trip_batches b WHERE b.template_id=t.id AND b.state='PUBLISHED' AND jsonb_array_length(b.trip_ids)>0)
      AND (t.next_check_at IS NULL OR ((t.next_check_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+$1::time) AT TIME ZONE 'Asia/Ho_Chi_Minh'<=clock_timestamp())
      ORDER BY t.next_check_at NULLS FIRST,t.id LIMIT 100`,[clock.recurringDriverCheckLocalTime]);
    const workIds:string[]=[];
    // A template transaction never waits on another template after acquiring schedule resources.
    for(const candidate of candidates) {
      const id=await this.db.transaction(async manager=>{
        const locked=await manager.query('SELECT id FROM recurring_trip_templates WHERE id=$1 FOR UPDATE SKIP LOCKED',[candidate.id]);
        if(!locked.length) return null;
        const template=await manager.findOneBy(RecurringTripTemplate,{id:candidate.id}),now=await this.now(manager);
        if (!template || template.archivedAt) return null;
        const policy=await this.settings.getAppSettings(manager);
        if(!template.nextCheckAt) {template.nextCheckAt=nextRecurringCheck(policy.recurringDriverCheckLocalTime,now);await manager.save(template);return null;}
        const due=adjustedRecurringCheck(template.nextCheckAt,policy.recurringDriverCheckLocalTime);
        if(due>now) return null;
        const period=new Date(due.getTime()+7*3600000).toISOString().slice(0,10);
        const dates=await this.missing(manager,template,now,policy.minDepartureLeadMinutes);
        template.nextCheckAt=nextRecurringCheck(policy.recurringDriverCheckLocalTime,now);
        await manager.save(template);
        if(!dates.length) return null;
        const automatic=template.publicationMode===PublicationMode.AUTOMATIC;
        let selected=dates;
        if(!automatic) {
          if(!await this.nearingEnd(manager,template.id,now,policy.recurringDriverReminderLeadMinutes)) return null;
          selected=[];
          for(const date of dates) try {
            await this.publication.assertReady(manager,template.ownerId,rebasePreparedTrip(template.prepared,recurringDeparture(date,template.localTime)),undefined,policy);
            selected.push(date);
          } catch(error) {if(!(error instanceof HttpException)) throw error;}
          if(!selected.length) return null;
          // Same revision and reviewable dates remain one reminder even across repeated triggers.
          const prior=await manager.query(`SELECT id FROM recurring_work_outbox WHERE template_id=$1 AND template_version=$2
            AND kind='SEND_PUBLICATION_REMINDER' AND dates=$3::jsonb LIMIT 1`,[template.id,template.version,JSON.stringify(selected)]);
          if(prior.length) return null;
        }
        return this.outbox.persist(manager,{operationKey:`${automatic?'generate':'remind'}:${template.id}:${template.version}:${template.automationAuthorizationVersion}:${period}`,
          kind:automatic?RecurringWorkKind.GENERATE_BATCH:RecurringWorkKind.SEND_PUBLICATION_REMINDER,templateId:template.id,
          templateVersion:template.version,authorizationVersion:template.automationAuthorizationVersion,dates:selected,dueAt:now});
      });
      if(id) workIds.push(id);
    }
    await this.dispatcher.enqueue(workIds);
    return workIds;
  }
  generate(workId:string):Promise<AutomationOutcome|null> {return this.execute(workId,RecurringWorkKind.GENERATE_BATCH);}
  sendPublicationReminder(workId:string):Promise<AutomationOutcome|null> {return this.execute(workId,RecurringWorkKind.SEND_PUBLICATION_REMINDER);}

  private async execute(workId:string,kind:RecurringWorkKind):Promise<AutomationOutcome|null> {
    const saved=await this.outbox.read(workId);
    if(!saved || saved.kind!==kind) throw new BadRequestException('Công việc định kỳ không hợp lệ.');
    if(['DONE','BLOCKED','OBSOLETE'].includes(saved.state)) return saved.result as unknown as AutomationOutcome;
    const claimed=await this.outbox.claim(workId);if(!claimed) return null;
    const generated:Trip[]=[],passengerWork:string[]=[];
    const heartbeat=setInterval(()=>{void this.outbox.renew(workId,claimed.leaseToken).catch(()=>undefined);},30000);heartbeat.unref();
    try {
      const completed=await this.db.transaction(async manager=>{
        const work=claimed.work;
        if(kind===RecurringWorkKind.GENERATE_BATCH) {
          const owner=await manager.findOneBy(RecurringTripTemplate,{id:work.templateId});
          if(owner) await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
            [`recurring-request:${owner.ownerId}:${lifecycleNotificationId('recurring.generate.batch',work.id)}`]);
        }
        const template=await manager.findOne(RecurringTripTemplate,{where:{id:work.templateId},lock:{mode:'pessimistic_write'}});
        let outcome:AutomationOutcome={state:'OBSOLETE',tripIds:[],reasonCode:'AUTHORIZATION_CHANGED'},notices:CreatedNotification[]=[];
        const expectedMode=kind===RecurringWorkKind.GENERATE_BATCH?PublicationMode.AUTOMATIC:PublicationMode.REMINDER_ONLY;
        if(template && !template.archivedAt && template.version===work.templateVersion && template.automationAuthorizationVersion===work.authorizationVersion && template.publicationMode===expectedMode) {
          const now=await this.now(manager),policy=await this.settings.getAppSettings(manager);
          const eligible=recurringDates(template.weekdays,template.localTime,policy.minDepartureLeadMinutes,now.getTime());
          const reminderExpiresAt = new Date(new Date(work.dueAt).getTime() + policy.recurringDriverReminderExpiryMinutes * 60000);
          if (kind === RecurringWorkKind.SEND_PUBLICATION_REMINDER && now >= reminderExpiresAt) outcome={state:"OBSOLETE",tripIds:[],reasonCode:"REMINDER_EXPIRED"};
          else if(work.dates.some(date=>!eligible.includes(date))) outcome={state:'OBSOLETE',tripIds:[],reasonCode:'STALE_DATES'};
          else {
            const existing=await manager.find(RecurringTripOccurrence,{where:{templateId:template.id,localDate:In(work.dates)}});
            const dates=work.dates.filter(date=>!existing.some(row=>row.localDate===date));
            if(!dates.length) outcome={state:'NOOP',tripIds:[]};
            else if(kind===RecurringWorkKind.GENERATE_BATCH) {
              const batch=await this.recurring.publishInTransaction(manager,template.ownerId,{templateId:template.id,expectedVersion:template.version,
                clientRequestId:lifecycleNotificationId('recurring.generate.batch',work.id),dates},generated,passengerWork);
              outcome={...batch,state:batch.state==='PUBLISHED'?'PUBLISHED':'BLOCKED'};
              notices=await this.notice(manager,work,template,outcome.state==='PUBLISHED'?RECURRING_PUBLICATION_NOTICES.PUBLISHED:RECURRING_PUBLICATION_NOTICES.BLOCKED,
                outcome.state==='PUBLISHED'?'Đã đăng lịch định kỳ':'Chưa đăng được lịch định kỳ',
                outcome.state==='PUBLISHED'?`Đã đăng ${batch.tripIds.length} chuyến. Xem lịch và khách định kỳ trong ứng dụng.`:'Cả đợt chưa được đăng. Hãy xem các ngày xung đột và xác nhận lại.');
            } else if(!await this.nearingEnd(manager,template.id,now,policy.recurringDriverReminderLeadMinutes)) outcome={state:'OBSOLETE',tripIds:[],reasonCode:'REMINDER_NOT_DUE'};
            else {
              const reviewable:string[]=[];
              for(const date of dates) try {await this.publication.assertReady(manager,template.ownerId,rebasePreparedTrip(template.prepared,recurringDeparture(date,template.localTime)),undefined,policy);reviewable.push(date);}
                catch(error){if(!(error instanceof HttpException))throw error;}
              if(reviewable.length!==dates.length) outcome={state:'BLOCKED',tripIds:[],reasonCode:'SCHEDULE_CONFLICT'};
              else {
                notices=await this.notice(manager,work,template,RECURRING_PUBLICATION_NOTICES.REMINDER,'Xem lịch định kỳ tiếp theo',
                  `Có ${dates.length} ngày mới cần xem và xác nhận: ${dates.join(', ')}. Mở lịch mới nhất để kiểm tra các ngày còn đăng được. Chưa có chuyến nào được đăng từ lời nhắc này.`, reminderExpiresAt);
                outcome={state:'REMINDED',tripIds:[]};
              }
            }
          }
        }
        await this.outbox.finish(manager,workId,claimed.leaseToken,outcome.state==='OBSOLETE'?'OBSOLETE':outcome.state==='BLOCKED'?'BLOCKED':'DONE',outcome);
        return {outcome,notices};
      });
      await this.recurring.afterPublication(generated,passengerWork);
      await this.dispatcher.enqueue(passengerWork);
      await this.delivery.enqueueCreated(completed.notices);
      return completed.outcome;
    } catch(error){if(error instanceof RecurringLeaseLostError)return null;await this.outbox.fail(workId,claimed.leaseToken);throw error;}
    finally {clearInterval(heartbeat);}
  }
  private async missing(manager:EntityManager,template:RecurringTripTemplate,now:Date,lead:number):Promise<string[]> {
    const dates=recurringDates(template.weekdays,template.localTime,lead,now.getTime());
    const existing=await manager.find(RecurringTripOccurrence,{where:{templateId:template.id,localDate:In(dates)}});
    return dates.filter(date=>!existing.some(row=>row.localDate===date));
  }
  private async nearingEnd(manager:EntityManager,templateId:string,now:Date,lead:number):Promise<boolean> {
    const [row]=await manager.query(`SELECT max(t.departure_time) AS last FROM recurring_trip_occurrences o JOIN trips t ON t.id=o.current_trip_id
      WHERE o.template_id=$1 AND t.status<>'CANCELLED'`,[templateId]);
    return publicationReminderDue(row?.last?new Date(row.last):null,now,lead);
  }
  private now(manager:EntityManager):Promise<Date> {return manager.query('SELECT clock_timestamp() AS now').then(rows=>new Date(rows[0].now));}
  private view(t:RecurringTripTemplate):RecurringTemplateView & {publicationMode:PublicationMode;nextCheckAt:Date|null} {
    return {id:t.id,version:t.version,weekdays:t.weekdays,localTime:t.localTime,originName:t.prepared.input.origin.stopName,
      destinationName:t.prepared.input.destination.stopName,publicationMode:t.publicationMode,nextCheckAt:t.nextCheckAt};
  }
  private notice(manager:EntityManager,work:RecurringWorkOutbox,template:RecurringTripTemplate,type:string,title:string,body:string,expiresAt?:Date) {
    return this.delivery.persist(manager,{eventId:lifecycleNotificationId(type,work.id),type,recurringTemplateId:template.id,
      aggregateVersion:template.version,expiresAt,messages:[{recipientId:template.ownerId,title,body}]});
  }
}
