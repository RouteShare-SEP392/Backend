import { Injectable, Logger, Optional } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { DataSource } from "typeorm";
import { Trip } from "../../entities/trip.entity";
import { TripStatus } from "../../enums/trip-status.enum";
import {
  TRIP_LIFECYCLE_QUEUE,
  JOB_TRIP_DEPARTURE_REMINDER,
  JOB_TRIP_NO_SHOW_CHECK,
  TRIP_NO_SHOW_GRACE_MS,
} from "../../queues/trip-lifecycle.constants";

@Injectable()
export class TripLifecycleSchedulerService {
  private recoveryCursor?: { departure: Date; id: string };
  private readonly logger = new Logger(TripLifecycleSchedulerService.name);
  constructor(
    private readonly dataSource: DataSource,
    @Optional()
    @InjectQueue(TRIP_LIFECYCLE_QUEUE)
    private readonly tripLifecycleQueue?: Queue,
  ) {}
  async scheduleTripLifecycleJobs(
    trip: Trip,
    driverId: string,
    quiet = false,
  ): Promise<void> {
    if (!this.tripLifecycleQueue) {
      return;
    }

    try {
      const nowMs = Date.now();
      const revision = trip.revision ?? 1;
      const suffix = revision === 1 ? "" : `-v${revision}`;
      const depMs = new Date(trip.departureTime).getTime();
      const reminderDelay = Math.max(0, depMs - 15 * 60000 - nowMs);
      const noShowDelay = Math.max(0, depMs + TRIP_NO_SHOW_GRACE_MS - nowMs);

      await this.tripLifecycleQueue.add(
        JOB_TRIP_DEPARTURE_REMINDER,
        {
          tripId: trip.id,
          driverId,
          revision,
          departureTime: trip.departureTime.toISOString(),
        },
        {
          delay: reminderDelay,
          jobId: `reminder-${trip.id}${suffix}`,
          removeOnComplete: { age: 8 * 86400, count: 10000 },
          attempts: 3,
          backoff: { type: "exponential", delay: 1000 },
        },
      );

      await this.tripLifecycleQueue.add(
        JOB_TRIP_NO_SHOW_CHECK,
        {
          tripId: trip.id,
          revision,
          departureTime: trip.departureTime.toISOString(),
        },
        {
          delay: noShowDelay,
          jobId: `no-show-${trip.id}${suffix}`,
          removeOnComplete: { age: 8 * 86400, count: 10000 },
          attempts: 3,
          backoff: { type: "exponential", delay: 1000 },
        },
      );

      if (!quiet)
        this.logger.log(
          `Đã lên lịch 2 lifecycle jobs cho chuyến xe ${trip.id} (Nhắc nhở: ${reminderDelay}ms, No-Show: ${noShowDelay}ms)`,
        );
    } catch (err: any) {
      this.logger.warn(
        `Không thể lên lịch BullMQ job cho chuyến xe ${trip.id}: ${err.message}`,
      );
    }
  }

  async recoverLifecycleJobs(): Promise<void> {
    const query = this.dataSource
      .getRepository(Trip)
      .createQueryBuilder("trip")
      .where("trip.status = :status", { status: TripStatus.PUBLISHED })
      .andWhere("trip.departureTime > clock_timestamp()");
    if (this.recoveryCursor)
      query.andWhere(
        "(trip.departureTime,trip.id) > (:departure,:id)",
        this.recoveryCursor,
      );
    const future = await query
      .orderBy("trip.departureTime", "ASC")
      .addOrderBy("trip.id", "ASC")
      .take(100)
      .getMany();
    for (const trip of future)
      await this.scheduleTripLifecycleJobs(trip, trip.driverId, true);
    const last = future.at(-1);
    this.recoveryCursor =
      future.length === 100 && last
        ? { departure: last.departureTime, id: last.id }
        : undefined;
  }
}
