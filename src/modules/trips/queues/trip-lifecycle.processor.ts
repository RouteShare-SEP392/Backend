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
import { DriverViolationService } from '../../drivers/services/driver-violation.service';
import { TripDepartureReminderEvent } from '../events/trip-departure-reminder.event';

@Processor(TRIP_LIFECYCLE_QUEUE)
@Injectable()
export class TripLifecycleProcessor extends WorkerHost {
  private readonly logger = new Logger(TripLifecycleProcessor.name);

  constructor(
    private readonly dataSource: DataSource,
    @Inject(EVENT_BUS_TOKEN)
    private readonly eventBus: IEventBus,
    private readonly violations: DriverViolationService,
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

    const event = await this.dataSource.transaction(async (manager) => {
      const trip = await manager.findOne(Trip, {
        where: { id: tripId }, lock: { mode: 'pessimistic_write' },
      });
      if (!trip) return null;
      // A retry after a post-commit event failure must still deliver the expiry.
      if (trip.status === TripStatus.EXPIRED) {
        return new TripExpiredEvent(trip.id, trip.driverId, trip.departureTime);
      }
      if (trip.status !== TripStatus.PUBLISHED) return null;
      if (trip.totalSeatsOffered !== trip.availableSeats) {
        throw new Error('Chưa thể xử lý chuyến có khách: cần tích hợp nghiệp vụ đặt chỗ.');
      }
      const expired = new TripExpiredEvent(trip.id, trip.driverId, trip.departureTime);
      await this.violations.recordExpiry(manager, expired);
      trip.status = TripStatus.EXPIRED;
      await manager.save(Trip, trip);
      return expired;
    });
    if (event) await this.eventBus.publish(event);
  }
}
