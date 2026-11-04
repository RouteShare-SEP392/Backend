import {
  Injectable,
  NotFoundException,
  Logger,
  Optional,
  HttpException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { DataSource, EntityManager } from "typeorm";
import { CreateTripInput } from "../dto/create-trip.input";
import { Trip } from "../entities/trip.entity";
import { TripStatus } from "../enums/trip-status.enum";
import {
  TRIP_LIFECYCLE_QUEUE,
  JOB_TRIP_DEPARTURE_REMINDER,
  JOB_TRIP_NO_SHOW_CHECK,
  TRIP_NO_SHOW_GRACE_MS,
} from "../queues/trip-lifecycle.constants";

import { TripPublicationService } from "./trip-publication.service";
import { TripScheduleService } from "./trip-schedule.service";
export { SCHEDULE_CONFLICT_BUFFER_MINUTES } from "./trip-schedule.service";
@Injectable()
export class TripsService {
  private readonly logger = new Logger(TripsService.name);
  constructor(
    private readonly dataSource: DataSource,
    private readonly publication: TripPublicationService,
    private readonly schedule: TripScheduleService,
    @Optional()
    @InjectQueue(TRIP_LIFECYCLE_QUEUE)
    private readonly tripLifecycleQueue?: Queue,
  ) {}
  async createTrip(driverId: string, input: CreateTripInput): Promise<Trip> {
    const prepared = await this.publication.prepare(driverId, input);
    let trip: Trip;
    try {
      trip = await this.dataSource.transaction((manager) =>
        this.publication.write(manager, driverId, prepared),
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        "Không thể lưu chuyến đi. Vui lòng thử lại sau.",
      );
    }
    await this.scheduleTripLifecycleJobs(trip, driverId);
    return trip;
  }
  async scheduleTripLifecycleJobs(trip: Trip, driverId: string): Promise<void> {
    if (!this.tripLifecycleQueue) {
      return;
    }

    try {
      const nowMs = Date.now();
      const depMs = new Date(trip.departureTime).getTime();
      const reminderDelay = Math.max(0, depMs - 15 * 60000 - nowMs);
      const noShowDelay = Math.max(0, depMs + TRIP_NO_SHOW_GRACE_MS - nowMs);

      await this.tripLifecycleQueue.add(
        JOB_TRIP_DEPARTURE_REMINDER,
        { tripId: trip.id, driverId },
        {
          delay: reminderDelay,
          jobId: `reminder-${trip.id}`,
          removeOnComplete: true,
          attempts: 3,
          backoff: { type: "exponential", delay: 1000 },
        },
      );

      await this.tripLifecycleQueue.add(
        JOB_TRIP_NO_SHOW_CHECK,
        { tripId: trip.id },
        {
          delay: noShowDelay,
          jobId: `no-show-${trip.id}`,
          removeOnComplete: true,
          attempts: 3,
          backoff: { type: "exponential", delay: 1000 },
        },
      );

      this.logger.log(
        `Đã lên lịch 2 lifecycle jobs cho chuyến xe ${trip.id} (Nhắc nhở: ${reminderDelay}ms, No-Show: ${noShowDelay}ms)`,
      );
    } catch (err: any) {
      this.logger.warn(
        `Không thể lên lịch BullMQ job cho chuyến xe ${trip.id}: ${err.message}`,
      );
    }
  }

  async validateNoScheduleConflict(
    driverId: string,
    vehicleId: string,
    departureTime: Date,
    estimatedArrivalTime: Date,
    manager: EntityManager | DataSource = this.dataSource,
  ): Promise<void> {
    return this.schedule.assertNoConflict(manager, {
      driverId,
      vehicleId,
      departureTime,
      estimatedArrivalTime,
    });
  }
  async findMyTrips(driverId: string, status?: TripStatus): Promise<Trip[]> {
    const where: any = { driverId };
    if (status) {
      where.status = status;
    }

    return this.dataSource.getRepository(Trip).find({
      where,
      relations: ["stops", "pricing", "vehicle", "vehicle.driverProfile"],
      order: { departureTime: "DESC" },
    });
  }

  async findTripById(id: string): Promise<Trip> {
    const trip = await this.dataSource.getRepository(Trip).findOne({
      where: { id },
      relations: [
        "stops",
        "pricing",
        "vehicle",
        "vehicle.driverProfile",
        "driver",
      ],
    });

    if (!trip) {
      throw new NotFoundException("Không tìm thấy chuyến đi");
    }

    return trip;
  }
}
