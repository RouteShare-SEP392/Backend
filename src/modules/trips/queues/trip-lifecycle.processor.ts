import { TripLifecycleSchedulerService } from "../services/lifecycle/trip-lifecycle-scheduler.service";
import { TripStop } from "../entities/trip-stop.entity";
import { OperationEvidenceCleanupService } from "../services/lifecycle/operation-evidence-cleanup.service";
import {
  compactLabel,
  vietnamNotificationTime,
} from "../../notifications/services/notification-content";
import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Job } from "bullmq";
import { Injectable, Logger, Optional } from "@nestjs/common";
import { DataSource } from "typeorm";
import {
  TRIP_LIFECYCLE_QUEUE,
  JOB_TRIP_DEPARTURE_REMINDER,
  JOB_TRIP_NO_SHOW_CHECK,
  JOB_TRIP_LIFECYCLE_RECOVERY,
  TripDepartureReminderPayload,
  TripNoShowCheckPayload,
} from "./trip-lifecycle.constants";
import { Trip } from "../entities/trip.entity";
import { TripStatus } from "../enums/trip-status.enum";
import { TripNoShowService } from "../services/lifecycle/trip-no-show.service";
import { lifecycleNotificationId } from "../../notifications/utils/lifecycle-notification-id";
import { NotificationDeliveryService } from "../../notifications/services/notification-delivery.service";

@Processor(TRIP_LIFECYCLE_QUEUE)
@Injectable()
export class TripLifecycleProcessor extends WorkerHost {
  private readonly logger = new Logger(TripLifecycleProcessor.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly delivery: NotificationDeliveryService,
    private readonly noShow: TripNoShowService,
    @Optional() private readonly evidence?: OperationEvidenceCleanupService,
    @Optional() private readonly lifecycle?: TripLifecycleSchedulerService,
  ) {
    super();
  }

  async process(job: Job): Promise<any> {
    switch (job.name) {
      case JOB_TRIP_DEPARTURE_REMINDER:
        return this.handleDepartureReminder(
          job.data as TripDepartureReminderPayload,
        );
      case JOB_TRIP_NO_SHOW_CHECK:
        return this.handleNoShowCheck(job.data as TripNoShowCheckPayload);
      case JOB_TRIP_LIFECYCLE_RECOVERY:
        await this.noShow.recover();
        await this.lifecycle?.recoverLifecycleJobs();
        return this.evidence?.clean();
      default:
        this.logger.warn(`Không nhận diện được job type: ${job.name}`);
        return null;
    }
  }

  async handleDepartureReminder(
    data: TripDepartureReminderPayload,
  ): Promise<void> {
    const created = await this.dataSource.transaction(async (manager) => {
      const trip = await manager.findOne(Trip, {
        where: { id: data.tripId },
        lock: { mode: "pessimistic_write" },
      });
      const revision = trip?.revision ?? 1;
      if (
        !trip ||
        trip.status !== TripStatus.PUBLISHED ||
        revision !== (data.revision ?? 1) ||
        (data.departureTime &&
          trip.departureTime.toISOString() !== data.departureTime) ||
        trip.departureTime.getTime() <= Date.now() ||
        trip.departureTime.getTime() > Date.now() + 15 * 60000
      )
        return [];
      const stops = await manager.find(TripStop, {
        where: { tripId: trip.id },
        order: { sequenceOrder: "ASC" },
      });
      const route = `${compactLabel(stops[0]?.stopName, "Điểm xuất phát")} → ${compactLabel(stops.at(-1)?.stopName, "Điểm đến")}`;
      return this.delivery.persist(manager, {
        eventId: lifecycleNotificationId(
          "trip.departure.reminder",
          revision === 1 ? trip.id : `${trip.id}:v${revision}`,
        ),
        type: "trip.departure.reminder",
        tripId: trip.id,
        aggregateVersion: revision,
        messages: [
          {
            recipientId: trip.driverId,
            title: "Chuyến đi sắp khởi hành",
            body: `${route} · Khởi hành ${vietnamNotificationTime(trip.departureTime)}. Vui lòng chuẩn bị đón khách đúng giờ.`,
          },
        ],
      });
    });
    await this.delivery.enqueueCreated(created);
  }

  async handleNoShowCheck(data: TripNoShowCheckPayload): Promise<void> {
    await this.noShow.check(data.tripId);
  }
}
