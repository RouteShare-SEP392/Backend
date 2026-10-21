import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { EntityManager } from 'typeorm';
import { FirebaseNotificationService } from './firebase-notification.service';

export interface NotificationMessage {
  recipientId: string;
  title: string;
  body: string;
}

export interface NotificationBatch {
  eventId: string;
  type: string;
  bookingId?: string;
  tripId?: string;
  aggregateVersion: number;
  messages: NotificationMessage[];
}

@Injectable()
export class NotificationDeliveryService {
  private readonly logger = new Logger(NotificationDeliveryService.name);
  constructor(private readonly push: FirebaseNotificationService) {}

  async persist(manager: EntityManager, batch: NotificationBatch): Promise<Array<{id: string; recipientId: string}>> {
    if (!batch.eventId || !batch.type || !!batch.bookingId === !!batch.tripId ||
      !Number.isInteger(batch.aggregateVersion) || batch.aggregateVersion < 1)
      throw new Error('Dữ liệu thông báo không hợp lệ.');
    const created: Array<{id: string; recipientId: string}> = [];
    for (const message of batch.messages) {
      const id = randomUUID();
      const rows = await manager.query(`INSERT INTO notifications
        (id,event_id,recipient_id,notification_type,booking_id,trip_id,aggregate_version,title,body)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT(event_id,recipient_id,notification_type) DO NOTHING RETURNING id`,
        [id, batch.eventId, message.recipientId, batch.type, batch.bookingId ?? null,
          batch.tripId ?? null, batch.aggregateVersion, message.title, message.body]);
      if (rows.length) created.push({id, recipientId: message.recipientId});
    }
    return created;
  }

  async pushCreated(created: Array<{id: string; recipientId: string}>): Promise<void> {
    for (const notification of created) {
      try {
        await this.push.sendToUsers([notification.recipientId], {
          title: 'RouteShare', body: 'Bạn có thông báo mới.', data: {notificationId: notification.id},
        });
      } catch {
        this.logger.warn(`Không gửi được push cho thông báo ${notification.id}.`);
      }
    }
  }
}
