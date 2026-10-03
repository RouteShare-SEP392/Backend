import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Injectable, Logger, Inject } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  TRIP_LIFECYCLE_QUEUE,
  JOB_TRIP_DEPARTURE_REMINDER,
  JOB_TRIP_NO_SHOW_CHECK,
  TripDepartureReminderPayload,
  TripNoShowCheckPayload,
} from './trip-lifecycle.constants';
import { Trip } from '../entities/trip.entity';
import { TripStatus } from '../enums/trip-status.enum';
import { IEventBus } from '../../../core/events/interfaces/event-bus.interface';
import { EVENT_BUS_TOKEN } from '../../../core/events/constants/events.constants';
import { TripExpiredEvent } from '../events/trip-expired.event';
import { TripNoShowDetectedEvent } from '../events/trip-no-show.event';
import { TripDepartureReminderEvent } from '../events/trip-departure-reminder.event';

@Processor(TRIP_LIFECYCLE_QUEUE)
@Injectable()
export class TripLifecycleProcessor extends WorkerHost {
  private readonly logger = new Logger(TripLifecycleProcessor.name);

  constructor(
    private readonly dataSource: DataSource,
    @Inject(EVENT_BUS_TOKEN)
    private readonly eventBus: IEventBus,
  ) {
    super();
  }

  async process(job: Job): Promise<any> {
    switch (job.name) {
      case JOB_TRIP_DEPARTURE_REMINDER:
        return this.handleDepartureReminder(job.data as TripDepartureReminderPayload);
      case JOB_TRIP_NO_SHOW_CHECK:
        return this.handleNoShowCheck(job.data as TripNoShowCheckPayload);
      default:
        this.logger.warn(`Không nhận diện được job type: ${job.name}`);
        return null;
    }
  }

  async handleDepartureReminder(data: TripDepartureReminderPayload): Promise<void> {
    const { tripId } = data;
    const trip = await this.dataSource.getRepository(Trip).findOne({
      where: { id: tripId },
    });

    if (!trip || trip.status !== TripStatus.PUBLISHED) {
      return;
    }

    this.logger.log(`Gửi nhắc nhở xuất phát trước 15 phút cho chuyến xe ${tripId}`);
    await this.eventBus.publish(
      new TripDepartureReminderEvent(trip.id, trip.driverId, trip.departureTime),
    );
  }

  async handleNoShowCheck(data: TripNoShowCheckPayload): Promise<void> {
    const { tripId } = data;

    await this.dataSource.transaction(async (manager) => {
      // 1. Khóa bi quan (Pessimistic Write Lock) trên chuyến đi
      const trip = await manager.findOne(Trip, {
        where: { id: tripId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!trip) {
        this.logger.warn(`Không tìm thấy chuyến đi ${tripId} trong job No-Show check`);
        return;
      }

      // Nếu chuyến đã chuyển trạng thái (đã bắt đầu, đã hủy hoặc đã hết hạn trước đó)
      if (trip.status !== TripStatus.PUBLISHED) {
        this.logger.log(
          `Chuyến đi ${tripId} hiện có trạng thái ${trip.status}. Bỏ qua kiểm tra No-Show.`,
        );
        return;
      }

      // 2. Kiểm tra xem chuyến có hành khách hay không
      const bookedSeats = trip.totalSeatsOffered - trip.availableSeats;
      const hasPassengers = bookedSeats > 0;

      if (!hasPassengers) {
        // TRƯỜNG HỢP 1: Không có khách đặt chỗ -> Chuyển sang EXPIRED
        trip.status = TripStatus.EXPIRED;
        await manager.save(Trip, trip);

        this.logger.log(
          `Chuyến xe ${tripId} đã quá hạn 15 phút không có người đặt chỗ -> Chuyển sang EXPIRED.`,
        );

        await this.eventBus.publish(
          new TripExpiredEvent(trip.id, trip.driverId, trip.departureTime),
        );
      } else {
        // TRƯỜNG HỢP 2: Có khách đặt chỗ nhưng tài xế không bắt đầu -> DRIVER NO-SHOW
        trip.status = TripStatus.CANCELLED;
        trip.cancellationReason = 'DRIVER_NO_SHOW';
        await manager.save(Trip, trip);

        this.logger.warn(
          `Tài xế ${trip.driverId} bỏ rơi chuyến đi ${tripId} (có ${bookedSeats} ghế đã đặt) -> CANCELLED (DRIVER_NO_SHOW).`,
        );

        await this.eventBus.publish(
          new TripNoShowDetectedEvent(
            trip.id,
            trip.driverId,
            [],
            [],
          ),
        );
      }
    });
  }
}
