import { closeEnrollmentChats } from '../../../chat/services/enrollment-chat-lifecycle';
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
import { nextRecurringCheck, adjustedRecurringCheck } from '../../engines/recurring-check.engine';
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
      const followers: { enrollmentId: string; passengerId: string }[] = await manager.query(`
        WITH stopped AS (
          UPDATE recurring_trip_enrollments SET status='STOPPED', stopped_at=$2, stopped_by=$3,
            version=version+1, updated_at=$2
          WHERE template_id=$1 AND status IN ('PENDING_APPROVAL','APPROVED','NEEDS_CONSENT')
          RETURNING id, passenger_id
        ) SELECT id AS "enrollmentId", passenger_id AS "passengerId" FROM stopped`, [template.id, template.archivedAt, driverId]);
      await closeEnrollmentChats(manager, followers.map(row => row.enrollmentId), template.archivedAt);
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
        messages: [...new Set(followers.map(row => row.passengerId))].map(passengerId => ({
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
    const candidates=await this.db.query(`SELECT t.id FROM recurring_trip_templates t WHERE t.archived_at IS NULL AND t.publication_mode='AUTOMATIC' AND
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
        if (template.publicationMode !== PublicationMode.AUTOMATIC) return null;
        return this.outbox.persist(manager,{operationKey:`generate:${template.id}:${template.version}:${template.automationAuthorizationVersion}:${period}`,
          kind:RecurringWorkKind.GENERATE_BATCH,templateId:template.id,
          templateVersion:template.version,authorizationVersion:template.automationAuthorizationVersion,dates,dueAt:now});
      });
      if(id) workIds.push(id);
    }
    await this.dispatcher.enqueue(workIds);
    await this.sendWeeklyNotices(clock.recurringDriverReminderExpiryMinutes);
    return workIds;
  }
  private async sendWeeklyNotices(lifetimeMinutes: number): Promise<void> {
    const notices = await this.db.transaction(async manager => {
      const [clock] = await manager.query(`
        WITH local_clock AS (SELECT clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh' AS local_now)
        SELECT to_char(date_trunc('week',local_now)+interval '7 days','YYYY-MM-DD') AS "weekStart",
          (date_trunc('week',local_now)+interval '4 days 18 hours') AT TIME ZONE 'Asia/Ho_Chi_Minh' AS friday,
          local_now >= date_trunc('week',local_now)+interval '6 days 18 hours' AS followup,
          local_now >= date_trunc('week',local_now)+interval '4 days 18 hours'
            AND local_now < date_trunc('week',local_now)+interval '6 days 18 hours' AS reminder
        FROM local_clock`);
      if (!clock.reminder && !clock.followup) return [];
      const type = clock.followup ? 'recurring.weekly.missing' : 'recurring.weekly.reminder';
      const locked = await manager.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS acquired',
        [`${type}:${clock.weekStart}`]);
      if (!locked[0].acquired) return [];
      const expiry = new Date(new Date(clock.friday).getTime() + lifetimeMinutes * 60000);
      if (clock.reminder && expiry <= await this.now(manager)) return [];
      const [claimed] = await manager.query(
        'INSERT INTO recurring_weekly_notice_runs (week_start, kind) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING week_start',
        [clock.weekStart, type],
      );
      if (!claimed) return [];
      const eventId = lifecycleNotificationId(type, clock.weekStart);
      const rows: { ownerId: string; enrollmentId?: string; passengerId?: string; localDate?: string }[] =
        clock.followup ? await manager.query(`
          WITH missing AS (
            SELECT t.id,t.owner_id,d.day::date AS day,extract(dow FROM d.day)::int AS weekday
            FROM recurring_trip_templates t
            CROSS JOIN generate_series($1::date,$1::date+6,interval '1 day') d(day)
            WHERE t.archived_at IS NULL AND t.publication_mode='REMINDER_ONLY'
              AND extract(dow FROM d.day)::int=ANY(t.weekdays)
              AND EXISTS(SELECT 1 FROM recurring_trip_batches b WHERE b.template_id=t.id AND b.state='PUBLISHED' AND jsonb_array_length(b.trip_ids)>0)
              AND NOT EXISTS(SELECT 1 FROM recurring_trip_occurrences o JOIN trips p ON p.id=o.current_trip_id
                WHERE o.template_id=t.id AND o.local_date=d.day::date AND p.status IN ('PUBLISHED','IN_PROGRESS','COMPLETED'))
          )
          SELECT m.owner_id AS "ownerId",e.id AS "enrollmentId",e.passenger_id AS "passengerId",to_char(m.day,'DD/MM') AS "localDate"
          FROM missing m LEFT JOIN recurring_trip_enrollments e ON e.template_id=m.id AND e.status='APPROVED'
            AND e.approved_scope->'weekdays' @> jsonb_build_array(m.weekday)
            AND e.scope->'weekdays' @> jsonb_build_array(m.weekday)
            AND NOT EXISTS(SELECT 1 FROM recurring_trip_enrollment_exceptions x WHERE x.enrollment_id=e.id AND m.day BETWEEN x.from_local_date AND x.through_local_date)
          ORDER BY m.day`, [clock.weekStart]) : await manager.query(`
          SELECT DISTINCT t.owner_id AS "ownerId" FROM recurring_trip_templates t
          WHERE t.archived_at IS NULL AND t.publication_mode='REMINDER_ONLY'
            AND EXISTS(SELECT 1 FROM recurring_trip_batches b WHERE b.template_id=t.id AND b.state='PUBLISHED' AND jsonb_array_length(b.trip_ids)>0)`);
      const created: CreatedNotification[] = [];
      for (const ownerId of new Set(rows.map(row => row.ownerId))) {
        created.push(...await this.delivery.persist(manager, {
          eventId, type, recurringManagementId: ownerId, aggregateVersion: 1,
          expiresAt: clock.reminder ? expiry : undefined,
          messages: [{ recipientId: ownerId, title: clock.reminder ? 'Xem lịch định kỳ tuần tới' : 'Lịch định kỳ tuần tới còn thiếu',
            body: clock.reminder ? 'Mở Chuyến định kỳ để xem lịch và đăng thêm chuyến nếu cần.' :
              `Chưa có chuyến cho các ngày ${[...new Set(rows.filter(row => row.ownerId === ownerId).map(row => row.localDate))].join(', ')}. Mở Chuyến định kỳ để kiểm tra.` }],
        }));
      }
      for (const enrollmentId of new Set(rows.flatMap(row => row.enrollmentId ? [row.enrollmentId] : []))) {
        const affected = rows.filter(row => row.enrollmentId === enrollmentId);
        created.push(...await this.delivery.persist(manager, {
          eventId: lifecycleNotificationId(type, `${clock.weekStart}:${enrollmentId}`), type, recurringEnrollmentId: enrollmentId, aggregateVersion: 1,
          messages: [{ recipientId: affected[0].passengerId!, title: 'Lịch định kỳ tuần tới còn thiếu',
            body: `Tài xế chưa có chuyến cho các ngày ${[...new Set(affected.map(row => row.localDate))].join(', ')}. Xem đăng ký để sắp xếp lịch đi.` }],
        }));
      }
      return created;
    });
    await this.delivery.enqueueCreated(notices);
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
        if(kind===RecurringWorkKind.GENERATE_BATCH && template && !template.archivedAt && template.version===work.templateVersion && template.automationAuthorizationVersion===work.authorizationVersion && template.publicationMode===expectedMode) {
          const now=await this.now(manager),policy=await this.settings.getAppSettings(manager);
          const eligible=recurringDates(template.weekdays,template.localTime,policy.minDepartureLeadMinutes,now.getTime());
          if(work.dates.some(date=>!eligible.includes(date))) outcome={state:'OBSOLETE',tripIds:[],reasonCode:'STALE_DATES'};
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
