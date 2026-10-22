import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { BookingNotificationWork } from '../../bookings/events/booking-notification-work';

export const BOOKING_NOTIFICATION_QUEUE = 'booking-notifications';

@Injectable()
export class BookingNotificationQueue {
  private readonly logger = new Logger(BookingNotificationQueue.name);
  constructor(@InjectQueue(BOOKING_NOTIFICATION_QUEUE) private readonly queue: Queue) {}

  async enqueue(work: BookingNotificationWork): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const enqueue = this.queue.add('deliver', work, {
        jobId: `${work.bookingId}-${work.transitionVersion}`,
        attempts: 5,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: { count: 1000 },
        removeOnFail: false,
      });
      await Promise.race([enqueue, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Hết thời gian chờ Redis.')), 3000);
      })]);
    } catch (error) {
      // Notification delivery is best effort. Booking state has already committed.
      this.logger.error(`Không thể xếp hàng thông báo cho booking ${work.bookingId}.`, error);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
