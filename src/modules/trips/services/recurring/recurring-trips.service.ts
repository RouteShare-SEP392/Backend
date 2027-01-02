import { withMeetingPolicy } from '../publication/meeting-policy';
import { IsNull } from "typeorm";
import { ACCOUNT_LOCK_REQUESTED, assertAccountOpen } from '../../../account-locks/account-lock-gate';
import { assertConductAllowed, CONDUCT_POINTS_EXHAUSTED } from '../../../conduct/conduct-gate';
import { resolvePublicationFeePolicy, DRIVER_FEE_BALANCE_EXHAUSTED } from '../../../driver-fees/driver-fee-ledger';
import { estimatePublicationFeeVnd } from '../../../driver-fees/engines/wallet-fee.engine';
import { RecurringPriorityService } from './recurring-priority.service';
import { RecurringWorkDispatcherService } from './recurring-work-dispatcher.service';
import { nextRecurringCheck } from '../../engines/recurring-check.engine';
import { NotificationDeliveryService, CreatedNotification } from '../../../notifications/services/notification-delivery.service';
import { applyTemplateEnrollmentPolicy } from './recurring-template-enrollment-policy';
import { AppSettings } from "../../../settings/dto/app-settings.dto";
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash } from "crypto";
import { DataSource, EntityManager, In } from "typeorm";
import { RecurringTripTemplate } from "../../entities/recurring-trip-template.entity";
import {
  RecurringTripBatch,
  RecurringDateOutcome,
} from "../../entities/recurring-trip-batch.entity";
import { RecurringTripOccurrence } from "../../entities/recurring-trip-occurrence.entity";
import {
  PublishRecurringBatchInput,
  SaveRecurringTemplateInput,
  UpdateRecurringScheduleInput,
} from "../../dto/recurring-trips.input";
import {
  RecurringBatchPreview,
  RecurringBatchResult,
  RecurringTemplateView,
} from "../../dto/recurring-trips.dto";
import {
  recurringDates,
  recurringDeparture,
  rebasePreparedTrip,
} from "../../engines/recurring-trip.engine";
import {
  PreparedTrip,
  TripPublicationService,
} from "../publication/trip-publication.service";
import {
  TripScheduleService,
} from "../publication/trip-schedule.service";
import { TripLifecycleSchedulerService } from "../lifecycle/trip-lifecycle-scheduler.service";
import { tripHorizon } from "../../utils/trip-horizon";
import { Trip } from "../../entities/trip.entity";
import {
  scheduleBusyReason,
  schedulesOverlap,
} from "../../utils/trip-schedule-conflict";
import {
  RecurringTripTemplateChange,
  RecurringTemplateSnapshot,
} from "../../entities/recurring-trip-template-change.entity";
import { recurringTemplateFingerprint } from "../../engines/recurring-template-fingerprint";
import { RecurringTemplateDraftView } from "../../dto/recurring-template-draft.dto";
import { recurringSchedulePoints, recurringTripDraft } from "../../utils/recurring-template-view";

@Injectable()
export class RecurringTripsService {
  constructor(
    private readonly db: DataSource,
    private readonly publication: TripPublicationService,
    private readonly schedule: TripScheduleService,
    private readonly lifecycle: TripLifecycleSchedulerService,
    private readonly delivery: NotificationDeliveryService,
    private readonly priority: RecurringPriorityService = new RecurringPriorityService(),
    @Optional() private readonly dispatcher?: RecurringWorkDispatcherService,
  ) {}
  private view(template: RecurringTripTemplate): RecurringTemplateView {
    return {
      id: template.id,
      version: template.version,
      weekdays: template.weekdays,
      localTime: template.localTime,
      restStopNames: (template.prepared.input.waypoints ?? []).map((stop) => stop.stopName),
      estimatedDurationMinutes: template.prepared.schedule?.totalDurationMinutes,
      originName: template.prepared.input.origin.stopName,
      destinationName: template.prepared.input.destination.stopName,
      originAddress: template.prepared.input.origin.stopAddress,
      destinationAddress: template.prepared.input.destination.stopAddress,
      publicationMode:template.publicationMode,
      nextCheckAt:template.nextCheckAt,
      automationAuthorizedAt:template.automationAuthorizedAt,
    };
  }
  private async owned(
    manager: EntityManager,
    ownerId: string,
    id: string,
    lock = false,
  ): Promise<RecurringTripTemplate> {
    const template = await manager.findOne(RecurringTripTemplate, {
      where: { id },
      ...(lock ? { lock: { mode: "pessimistic_write" as const } } : {}),
    });
    if (!template || template.archivedAt || template.ownerId !== ownerId)
      throw new ForbiddenException(
        "Bạn không có quyền truy cập lịch định kỳ này.",
      );
    return template;
  }
  async list(ownerId: string): Promise<RecurringTemplateView[]> {
    const rows = await this.db
      .getRepository(RecurringTripTemplate)
      .find({ where: { ownerId, archivedAt: IsNull() }, order: { updatedAt: "DESC" }, take: 100 });
    if (!rows.length) return [];
    const counts: { templateId: string; pending: number; approved: number }[] = await this.db.query(
      `SELECT template_id AS "templateId",
         (count(*) FILTER (WHERE status = 'PENDING_APPROVAL' OR (status = 'APPROVED' AND pending_weekdays IS NOT NULL)))::int AS pending,
         (count(*) FILTER (WHERE status = 'APPROVED'))::int AS approved
       FROM recurring_trip_enrollments
       WHERE template_id = ANY($1::uuid[]) AND status IN ('PENDING_APPROVAL', 'APPROVED')
       GROUP BY template_id`,
      [rows.map((row) => row.id)],
    );
    const countsByTemplate = new Map(counts.map((row) => [row.templateId, row]));
    return rows.map((row) => ({
      ...this.view(row),
      schedulePoints: recurringSchedulePoints(row.prepared),
      pendingEnrollmentCount: countsByTemplate.get(row.id)?.pending ?? 0,
      approvedEnrollmentCount: countsByTemplate.get(row.id)?.approved ?? 0,
    }));
  }
  async draft(
    ownerId: string,
    templateId: string,
  ): Promise<RecurringTemplateDraftView> {
    const template = await this.owned(this.db.manager, ownerId, templateId);
    const policy = await this.publication.getPolicy();
    const date = recurringDates(
      template.weekdays,
      template.localTime,
      policy.minDepartureLeadMinutes,
    )[0];
    return {
      template: this.view(template),
      trip: recurringTripDraft(
        rebasePreparedTrip(
          template.prepared,
          recurringDeparture(date, template.localTime),
        ),
      ),
    };
  }
  async save(
    ownerId: string,
    input: SaveRecurringTemplateInput,
    id?: string,
    expectedVersion?: number,
  ): Promise<RecurringTemplateView> {
    const fingerprint = recurringTemplateFingerprint({
      operation: "SAVE",
      id,
      expectedVersion,
      trip: input.trip,
      weekdays: [...input.weekdays].sort(),
    });
    const replay = await this.templateReplay(
      this.db.manager,
      ownerId,
      input.clientRequestId,
      fingerprint,
    );
    if (replay) return replay;
    const existing = id
      ? await this.owned(this.db.manager, ownerId, id)
      : undefined;
    const prepared = await this.publication.prepare(
      ownerId,
      withMeetingPolicy(input.trip),
      existing?.prepared,
    );
    // No driver profile/KYC/media projection is stored in the reusable template.
    prepared.vehicle = {
      id: prepared.vehicle.id,
      vehicleType: prepared.vehicle.vehicleType,
    } as typeof prepared.vehicle;
    const localTime = new Date(prepared.departureDate.getTime() + 7 * 3600000)
      .toISOString()
      .slice(11, 16);
    recurringDates(
      input.weekdays,
      localTime,
      prepared.settings.minDepartureLeadMinutes,
    );
    const notices: CreatedNotification[] = [];
    const result = await this.db.transaction(async (manager) => {
      await this.lockTemplateRequest(manager, ownerId, input.clientRequestId);
      const replay = await this.templateReplay(
        manager,
        ownerId,
        input.clientRequestId,
        fingerprint,
      );
      if (replay) return replay;
      const template = id
        ? await this.owned(manager, ownerId, id, true)
        : manager.create(RecurringTripTemplate, { ownerId, version: 0 });
      if (id && template.version !== expectedVersion)
        throw new BadRequestException("Lịch đã thay đổi. Vui lòng tải lại.");
      const before = id ? this.templateSnapshot(template) : null;
      Object.assign(template, {
        weekdays: [...input.weekdays].sort(),
        localTime,
        prepared,
        version: template.version + 1,
      });
      const saved = await manager.save(RecurringTripTemplate, template);
      if(before) notices.push(...await applyTemplateEnrollmentPolicy(manager,saved,before,this.delivery));
      return this.recordTemplateChange(
        manager,
        ownerId,
        input.clientRequestId,
        fingerprint,
        "SAVE",
        before,
        saved,
      );
    });
    await this.delivery.enqueueCreated(notices);
    return result;
  }
  async updateSchedule(
    ownerId: string,
    input: UpdateRecurringScheduleInput,
  ): Promise<RecurringTemplateView> {
    const fingerprint = recurringTemplateFingerprint({
      operation: "SCHEDULE",
      ...input,
      clientRequestId: undefined,
      weekdays: [...input.weekdays].sort(),
    });
    const notices: CreatedNotification[] = [];
    const result = await this.db.transaction(async (manager) => {
      await this.lockTemplateRequest(manager, ownerId, input.clientRequestId);
      const replay = await this.templateReplay(
        manager,
        ownerId,
        input.clientRequestId,
        fingerprint,
      );
      if (replay) return replay;
      const template = await this.owned(
        manager,
        ownerId,
        input.templateId,
        true,
      );
      if (template.version !== input.expectedVersion)
        throw new BadRequestException("Lịch đã thay đổi. Vui lòng tải lại.");
      const before = this.templateSnapshot(template);
      const policy = await this.publication.getPolicy(manager);
      const date = recurringDates(
        input.weekdays,
        input.localTime,
        policy.minDepartureLeadMinutes,
      )[0];
      const departure = recurringDeparture(date, input.localTime);
      template.prepared = rebasePreparedTrip(template.prepared, departure);
      template.weekdays = [...input.weekdays].sort();
      template.localTime = input.localTime;
      template.version += 1;
      const saved = await manager.save(RecurringTripTemplate, template);
      if(before) notices.push(...await applyTemplateEnrollmentPolicy(manager,saved,before,this.delivery));
      return this.recordTemplateChange(
        manager,
        ownerId,
        input.clientRequestId,
        fingerprint,
        "SCHEDULE",
        before,
        saved,
      );
    });
    await this.delivery.enqueueCreated(notices);
    return result;
  }
  private templateSnapshot(
    template: RecurringTripTemplate,
  ): RecurringTemplateSnapshot {
    return structuredClone({
      ...this.view(template),
      prepared: template.prepared,
    });
  }
  private async lockTemplateRequest(
    manager: EntityManager,
    ownerId: string,
    key: string,
  ): Promise<void> {
    await manager.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`recurring-template:${ownerId}:${key}`],
    );
  }
  private async templateReplay(
    manager: EntityManager,
    ownerId: string,
    key: string,
    fingerprint: string,
  ): Promise<RecurringTemplateView | null> {
    const previous = await manager.findOne(RecurringTripTemplateChange, {
      where: { ownerId, clientRequestId: key },
    });
    if (!previous) return null;
    if (previous.fingerprint !== fingerprint)
      throw new BadRequestException(
        "Mã yêu cầu đã được dùng cho một thay đổi mẫu lịch khác.",
      );
    return previous.result;
  }
  private async recordTemplateChange(
    manager: EntityManager,
    ownerId: string,
    key: string,
    fingerprint: string,
    operation: "SAVE" | "SCHEDULE",
    beforeValues: RecurringTemplateSnapshot | null,
    template: RecurringTripTemplate,
  ): Promise<RecurringTemplateView> {
    const result = this.view(template);
    await manager.save(
      RecurringTripTemplateChange,
      manager.create(RecurringTripTemplateChange, {
        ownerId,
        templateId: template.id,
        clientRequestId: key,
        fingerprint,
        operation,
        beforeValues,
        afterValues: this.templateSnapshot(template),
        result,
      }),
    );
    return result;
  }
  private async dateOutcomes(
    manager: EntityManager,
    ownerId: string,
    template: RecurringTripTemplate,
    selected?: Set<string>,
    policy?: AppSettings,
    now = Date.now(),
  ): Promise<RecurringDateOutcome[]> {
    const appliedPolicy = policy ?? (await this.publication.getPolicy(manager));
    const dates = recurringDates(
      template.weekdays,
      template.localTime,
      appliedPolicy.minDepartureLeadMinutes,
      now,
    );
    const existing = await manager.find(RecurringTripOccurrence, {
      where: { templateId: template.id, localDate: In(dates) },
    });
    const byDate = new Map(existing.map((row) => [row.localDate, row]));
    const outcomes: RecurringDateOutcome[] = [];
    for (const localDate of dates) {
      const departureTime = recurringDeparture(localDate, template.localTime);
      const prior = byDate.get(localDate);
      if (prior) {
        outcomes.push({
          localDate,
          departureTime,
          state: "EXISTING",
          tripId: prior.currentTripId,
          reason: "Ngày này đã có chuyến được đăng; không tạo lại.",
        });
        continue;
      }
      if (selected && !selected.has(localDate)) {
        outcomes.push({ localDate, departureTime, state: "OMITTED" });
        continue;
      }
      try {
        await this.publication.assertReady(
          manager,
          ownerId,
          rebasePreparedTrip(template.prepared, departureTime),
          undefined,
          appliedPolicy,
        );
        outcomes.push({ localDate, departureTime, state: "ELIGIBLE" });
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        outcomes.push({
          localDate,
          departureTime,
          state: "BLOCKED",
          reason: error.message,
        });
      }
    }
    for (const localDate of selected ?? [])
      if (!dates.includes(localDate))
        outcomes.push({
          localDate,
          departureTime: recurringDeparture(localDate, template.localTime),
          state: "BLOCKED",
          reason:
            "Ngày chọn nằm ngoài lịch 7 ngày hoặc không thuộc thứ đã đăng ký.",
        });
    // Preview retains the earliest fitting occurrences. Publication checks exactly
    // the explicitly selected dates, never silently replacing a rejected date.
    const accepted: RecurringDateOutcome[] = [];
    const duration =
      new Date(template.prepared.arrivalDate).getTime() -
      new Date(template.prepared.departureDate).getTime();
    for (const row of [...outcomes].sort((a, b) =>
      a.localDate.localeCompare(b.localDate),
    )) {
      if (row.state !== "ELIGIBLE") continue;
      const start = row.departureTime.getTime();
      const conflict = accepted.find((prior) =>
        schedulesOverlap(
          start,
          start + duration,
          prior.departureTime.getTime(),
          prior.departureTime.getTime() + duration,
          appliedPolicy.scheduleConflictBufferMinutes * 60000,
        ),
      );
      if (conflict) {
        row.state = "BLOCKED";
        row.reason = scheduleBusyReason(
          conflict.departureTime,
          new Date(conflict.departureTime.getTime() + duration),
          appliedPolicy.scheduleConflictBufferMinutes,
        );
      } else accepted.push(row);
    }
    return outcomes;
  }
  async previewRecurringBatch(
    ownerId: string,
    templateId: string,
  ): Promise<RecurringBatchPreview> {
    return this.db.transaction(async (manager) => {
      const template = await this.owned(manager, ownerId, templateId);
      await this.schedule.lockResources(manager, ownerId, [
        template.prepared.input.vehicleId,
      ]);
      const policy = await this.publication.getPolicy(manager);
      const now = Date.now();
      const windowDates = recurringDates(
        [0, 1, 2, 3, 4, 5, 6],
        template.localTime,
        policy.minDepartureLeadMinutes,
        now,
      );
      const dates = await this.dateOutcomes(
        manager,
        ownerId,
        template,
        undefined,
        policy,
        now,
      );
      return {
        template: this.view(template),
        windowStart: windowDates[0],
        windowEnd: windowDates[windowDates.length - 1],
        dates,
      };
    });
  }
  private async recordAttempt(
    manager: EntityManager,
    ownerId: string,
    templateId: string,
    state: string,
    outcomes: RecurringDateOutcome[],
    tripIds: string[],
    batchId?: string,
  ): Promise<void> {
    await manager.query(
      "INSERT INTO recurring_trip_attempts(owner_id,template_id,batch_id,state,outcomes,trip_ids) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb)",
      [
        ownerId,
        templateId,
        batchId ?? null,
        state,
        JSON.stringify(outcomes),
        JSON.stringify(tripIds),
      ],
    );
  }
  private fingerprint(input: PublishRecurringBatchInput): string {
    return createHash("sha256")
      .update(
        JSON.stringify([
          input.templateId,
          input.expectedVersion,
          [...input.dates].sort(),
        ]),
      )
      .digest("hex");
  }
  private result(batch: RecurringTripBatch): RecurringBatchResult {
    return {
      batchId: batch.id,
      state: batch.state,
      tripIds: batch.tripIds,
      outcomes: batch.outcomes.map((row) => ({
        ...row,
        departureTime: new Date(row.departureTime),
      })),
    };
  }
  async publishRecurringBatch(
    ownerId: string,
    input: PublishRecurringBatchInput,
  ): Promise<RecurringBatchResult> {
    if (
      !input.dates.length ||
      input.dates.length > 7 ||
      new Set(input.dates).size !== input.dates.length ||
      input.dates.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d))
    )
      throw new BadRequestException("Danh sách ngày đăng chuyến không hợp lệ.");
    const fingerprint = this.fingerprint(input);
    const generated: Trip[] = [];
    const workIds:string[]=[];
    try {
      const result = await this.db.transaction(manager => this.publishInTransaction(manager,ownerId,input,generated,workIds));
      for (const trip of generated)
        await this.lifecycle.scheduleTripLifecycleJobs(trip, ownerId);
      await this.dispatcher?.enqueue(workIds);
      return result;
    } catch (error) {
      try {
        await this.db.transaction(async (manager) => {
          const owned = await manager.findOne(RecurringTripTemplate, {
            where: { id: input.templateId, ownerId },
          });
          if (owned && owned.ownerId === ownerId)
            await this.recordAttempt(
              manager,
              ownerId,
              owned.id,
              "FAILED",
              input.dates.map((localDate) => ({
                localDate,
                departureTime: recurringDeparture(localDate, owned.localTime),
                state: "BLOCKED",
                reason:
                  "Đợt đăng chưa hoàn tất. Kiểm tra lại điều kiện và thử lại với cùng yêu cầu.",
              })),
              [],
            );
        });
      } catch {
        /* A database outage cannot promise persisted audit evidence. */
      }
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        "Không thể đăng lịch chuyến đi. Vui lòng thử lại với cùng yêu cầu.",
      );
    }
  }
  /** Caller owns transaction and post-commit lifecycle/work dispatch. */
  async publishInTransaction(manager:EntityManager,ownerId:string,input:PublishRecurringBatchInput,generated:Trip[],workIds:string[]):Promise<RecurringBatchResult> {
    const fingerprint=this.fingerprint(input);
  await manager.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
    [`recurring-request:${ownerId}:${input.clientRequestId}`],
  );
  const template = await this.owned(
    manager,
    ownerId,
    input.templateId,
    true,
  );
  const previous = await manager.findOne(RecurringTripBatch, {
    where: { ownerId, clientRequestId: input.clientRequestId },
  });
  if (previous && previous.fingerprint !== fingerprint)
    throw new BadRequestException(
      "Mã yêu cầu đã được dùng cho một đợt đăng khác.",
    );
  if (previous?.state === "PUBLISHED") return this.result(previous);
  if (template.version !== input.expectedVersion)
    throw new BadRequestException(
      "Lịch đã thay đổi. Vui lòng xem trước lại.",
    );
  await this.schedule.lockResources(manager, ownerId, [
    template.prepared.input.vehicleId,
  ]);
  const policy = await this.publication.getPolicy(manager);
  const selected = new Set(input.dates);
  const outcomes = await this.dateOutcomes(
    manager,
    ownerId,
    template,
    selected,
    policy,
    new Date((await manager.query('SELECT clock_timestamp() AS now'))[0].now).getTime(),
  );
  const chosen = outcomes.filter((row) => selected.has(row.localDate));
   if (chosen.length && chosen.every((row) => row.state === 'ELIGIBLE')) {
    try {
      await assertAccountOpen(manager, ownerId);
      await assertConductAllowed(manager, ownerId, 'DRIVER');
       const feePerTrip = estimatePublicationFeeVnd(
         template.prepared.totalEstimatedFare, policy.platformFeePercent,
       );
       await resolvePublicationFeePolicy(
         manager, ownerId, policy.walletMinPublicationBalanceVnd, feePerTrip * BigInt(chosen.length),
       );
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) ||
        (error.code !== CONDUCT_POINTS_EXHAUSTED && error.code !== DRIVER_FEE_BALANCE_EXHAUSTED &&
          error.code !== ACCOUNT_LOCK_REQUESTED)) throw error;
      for (const row of chosen) {
        if (row.state === 'ELIGIBLE') {
          row.state = 'BLOCKED';
           row.reason = error.message;
           row.reasonCode = String(error.code);
        }
      }
    }
  }
  const invalid = chosen.some((row) => row.state !== "ELIGIBLE");
  const batch = manager.create(RecurringTripBatch, {
    ...(previous ?? {}),
    ownerId,
    templateId: template.id,
    templateVersion: template.version,
    clientRequestId: input.clientRequestId,
    fingerprint,
    windowStart: new Date(tripHorizon().start + 7 * 3600000).toISOString().slice(0, 10),
    state: invalid ? "BLOCKED" : "PUBLISHED",
    outcomes,
    tripIds: [],
  });
  const saved = await manager.save(RecurringTripBatch, batch);
  if (invalid) {
    await this.recordAttempt(
      manager,
      ownerId,
      template.id,
      "BLOCKED",
      outcomes,
      [],
      saved.id,
    );
    return this.result(saved);
  }
  for (const row of chosen.sort((a, b) =>
    a.localDate.localeCompare(b.localDate),
  )) {
    const trip = await this.publication.write(
      manager,
      ownerId,
      rebasePreparedTrip(template.prepared, row.departureTime),
      policy,
    );
    generated.push(trip);
    row.state = "PUBLISHED";
    row.tripId = trip.id;
    const occurrence=await manager.save(RecurringTripOccurrence,manager.create(RecurringTripOccurrence,{
      templateId:template.id,localDate:row.localDate,batchId:saved.id,currentTripId:trip.id,
    }));
    const publishedAt=new Date((await manager.query('SELECT clock_timestamp() AS now'))[0].now);
    await this.priority.initialize(manager,trip,occurrence.id,publishedAt,policy);
    const work=await manager.query("SELECT id FROM recurring_work_outbox WHERE occurrence_id=$1 AND state='PENDING'",[occurrence.id]);
    workIds.push(...work.map(row=>row.id));
  }
  if(!template.nextCheckAt) {
    template.nextCheckAt=nextRecurringCheck(policy.recurringDriverCheckLocalTime,new Date((await manager.query('SELECT clock_timestamp() AS now'))[0].now));
    await manager.save(template);
  }
  saved.tripIds = generated.map((trip) => trip.id);
  saved.outcomes = outcomes;
  await manager.save(RecurringTripBatch, saved);
  await this.recordAttempt(
    manager,
    ownerId,
    template.id,
    "PUBLISHED",
    outcomes,
    saved.tripIds,
    saved.id,
  );
  return this.result(saved);
  }
  async afterPublication(generated:Trip[],workIds:string[]):Promise<void> {
    for(const trip of generated) await this.lifecycle.scheduleTripLifecycleJobs(trip,trip.driverId);
    await this.dispatcher?.enqueue(workIds);
  }

}
