import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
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
import { TripExpiredEvent } from '../events/trip-expired.event';
import { DriverViolationService } from '../../drivers/services/driver-violation.service';
import { NotificationDeliveryService } from '../../notifications/services/notification-delivery.service';

function notificationEventId(type: string, tripId: string): string {
  const hex = createHash('sha256').update(`${type}:${tripId}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

@Processor(TRIP_LIFECYCLE_QUEUE)
@Injectable()
export class TripLifecycleProcessor extends WorkerHost {
  private readonly logger = new Logger(TripLifecycleProcessor.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly delivery: NotificationDeliveryService,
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
    const created = await this.dataSource.transaction(manager => this.delivery.persist(manager, {
      eventId: notificationEventId('trip.departure.reminder', trip.id),
      type: 'trip.departure.reminder', tripId: trip.id, aggregateVersion: 1,
      messages: [{recipientId: trip.driverId, title: 'Chuyến đi sắp khởi hành! ⏰',
        body: 'Chuyến đi của bạn sẽ xuất phát trong 15 phút nữa. Vui lòng chuẩn bị và đón khách đúng giờ.'}],
    }));
    await this.delivery.pushCreated(created);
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
      const [{has_bookings: hasBookings}] = await manager.query(`SELECT EXISTS (
        SELECT 1 FROM bookings WHERE trip_id=$1 AND status IN ('PENDING','CONFIRMED')
      ) AS has_bookings`, [trip.id]);
      if (hasBookings) {
        throw new Error('Chưa thể xử lý chuyến có khách: cần tích hợp nghiệp vụ đặt chỗ.');
      }
      const expired = new TripExpiredEvent(trip.id, trip.driverId, trip.departureTime);
      await this.violations.recordExpiry(manager, expired);
      trip.status = TripStatus.EXPIRED;
      await manager.save(Trip, trip);
      return expired;
    });
    if (event) {
      const created = await this.dataSource.transaction(manager => this.delivery.persist(manager, {
        eventId: notificationEventId('trip.expired', event.tripId),
        type: 'trip.expired', tripId: event.tripId, aggregateVersion: 1,
        messages: [{recipientId: event.driverId, title: 'Chuyến đi đã hết hạn ℹ️',
          body: 'Chuyến đi không có hành khách và đã quá giờ khởi hành nên hệ thống đã tự động đóng.'}],
      }));
      await this.delivery.pushCreated(created);
    }
  }
}
