import { notificationSubject, NotificationSubject } from "../notification-subject";
import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { EntityManager } from "typeorm";
import { NotificationPushDispatcher } from "./notification-push-dispatcher.service";

export interface NotificationMessage {
  recipientId: string;
  title: string;
  body: string;
}

export interface NotificationBatch extends NotificationSubject {
  eventId: string;
  type: string;
  bookingId?: string;
  tripId?: string;
  aggregateVersion: number;
  expiresAt?: Date;
  messages: NotificationMessage[];
}

export interface CreatedNotification extends NotificationSubject {
  title: string;
  body: string;
  id: string;
  recipientId: string;
  bookingId?: string;
  tripId?: string;
}

@Injectable()
export class NotificationDeliveryService {
  constructor(private readonly dispatcher: NotificationPushDispatcher) {}

  async persist(
    manager: EntityManager,
    batch: NotificationBatch,
  ): Promise<CreatedNotification[]> {
    if (
      !batch.eventId ||
      !batch.type ||
      !Number.isInteger(batch.aggregateVersion) ||
      batch.aggregateVersion < 1
    )
      throw new Error("Dữ liệu thông báo không hợp lệ.");
    const subject = notificationSubject(batch);
    const created: CreatedNotification[] = [];
    const [extraColumn, extraId] = batch.walletOwnerId ? [',wallet_owner_id', batch.walletOwnerId]
      : batch.accountLockId ? [',account_lock_id', batch.accountLockId]
        : batch.driverProfileId ? [',driver_profile_id', batch.driverProfileId] : ['', undefined];
    for (const message of batch.messages) {
      const id = randomUUID();
      const body = message.body;
      const rows = await manager.query(
        `WITH inserted AS (INSERT INTO notifications
        (id,event_id,recipient_id,notification_type,booking_id,trip_id,aggregate_version,title,body,recurring_template_id,recurring_enrollment_id,recurring_management_id,support_case_id${extraColumn})
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$13,$14${extraId ? ',$15' : ''})
        ON CONFLICT(event_id,recipient_id,notification_type) DO NOTHING RETURNING id), reminder_expiry AS (
          INSERT INTO recurring_publication_reminder_expiries(notification_id,expires_at)
          SELECT id,$12::timestamptz FROM inserted WHERE $12::timestamptz IS NOT NULL
        ), intents AS (
          INSERT INTO notification_push_outbox(notification_id,expires_at)
          SELECT id,LEAST(now()+interval '24 hours',$12::timestamptz) FROM inserted
          ON CONFLICT(notification_id) DO NOTHING RETURNING notification_id)
          SELECT id FROM inserted`,
        [
          id,
          batch.eventId,
          message.recipientId,
          batch.type,
          batch.bookingId ?? null,
          batch.tripId ?? null,
          batch.aggregateVersion,
          message.title,
          body,
          batch.recurringTemplateId ?? null,
          batch.recurringEnrollmentId ?? null,
          batch.expiresAt ?? null,
          batch.recurringManagementId ?? null,
          batch.supportCaseId ?? null,
          ...(extraId ? [extraId] : []),
        ],
      );
      if (rows.length)
        created.push({
          id,
          recipientId: message.recipientId,
          title: message.title,
          body,
          ...subject,
        });
    }
    return created;
  }

  async enqueueCreated(created: CreatedNotification[]): Promise<void> {
    await this.dispatcher.enqueueCreated(created);
  }
}
