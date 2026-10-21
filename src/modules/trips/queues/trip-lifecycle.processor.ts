import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  TRIP_LIFECYCLE_QUEUE,
  JOB_TRIP_DEPARTURE_REMINDER,
  JOB_TRIP_NO_SHOW_CHECK,
  JOB_TRIP_LIFECYCLE_RECOVERY,
  TripDepartureReminderPayload,
  TripNoShowCheckPayload,
} from './trip-lifecycle.constants';
import { Trip } from '../entities/trip.entity';
import { TripStatus } from '../enums/trip-status.enum';
import {
  TripNoShowService,
  lifecycleNotificationId,
} from '../services/trip-no-show.service';
import { NotificationDeliveryService } from '../../notifications/services/notification-delivery.service';

@Processor(TRIP_LIFECYCLE_QUEUE)
@Injectable()
export class TripLifecycleProcessor extends WorkerHost {
  private readonly logger = new Logger(TripLifecycleProcessor.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly delivery: NotificationDeliveryService,
    private readonly noShow: TripNoShowService,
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
        return this.noShow.recover();
      default:
        this.logger.warn(`Không nhận diện được job type: ${job.name}`);
        return null;
    }
  }

  async handleDepartureReminder(
    data: TripDepartureReminderPayload,
  ): Promise<void> {
    const { tripId } = data;
    const trip = await this.dataSource.getRepository(Trip).findOne({
      where: { id: tripId },
    });

    if (
      !trip ||
      trip.status !== TripStatus.PUBLISHED ||
      trip.departureTime.getTime() <= Date.now()
    ) {
      return;
    }

    this.logger.log(
      `Gửi nhắc nhở xuất phát trước 15 phút cho chuyến xe ${tripId}`,
    );
    const created = await this.dataSource.transaction((manager) =>
      this.delivery.persist(manager, {
        eventId: lifecycleNotificationId('trip.departure.reminder', trip.id),
        type: 'trip.departure.reminder',
        tripId: trip.id,
        aggregateVersion: 1,
        messages: [
          {
            recipientId: trip.driverId,
            title: 'Chuyến đi sắp khởi hành! ⏰',
            body: 'Chuyến đi của bạn sẽ xuất phát trong 15 phút nữa. Vui lòng chuẩn bị và đón khách đúng giờ.',
          },
        ],
      }),
    );
    await this.delivery.pushCreated(created);
  }

  async handleNoShowCheck(data: TripNoShowCheckPayload): Promise<void> {
    await this.noShow.check(data.tripId);
  }
}
