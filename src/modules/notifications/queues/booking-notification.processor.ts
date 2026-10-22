import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { DataSource } from 'typeorm';
import { BookingNotificationWork } from '../../bookings/events/booking-notification-work';
import { BOOKING_NOTIFICATION_QUEUE } from './booking-notification.queue';
import { BookingNotificationService } from '../services/booking-notification.service';

@Processor(BOOKING_NOTIFICATION_QUEUE)
export class BookingNotificationProcessor extends WorkerHost {
  constructor(private readonly db: DataSource, private readonly notifications: BookingNotificationService) { super(); }

  async process(job: Job<BookingNotificationWork>): Promise<void> {
    const created = await this.db.transaction(manager => this.notifications.persistForBoth(manager, job.data));
    await this.notifications.pushCreated(created);
  }
}
