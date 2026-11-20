import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import type { NotificationPushQueue } from '../queues/notification-push.queue';
import { FirebaseNotificationService } from './firebase-notification.service';
import { PUSH_SCAN_MS, retryDelay } from './notification-push-policy';

@Injectable()
export class ChatPushDeliveryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatPushDeliveryService.name);
  private timer?: NodeJS.Timeout;
  private scanning = false;

  constructor(
    private readonly db: DataSource,
    @Inject('NotificationPushQueue') private readonly queue: NotificationPushQueue,
    private readonly push: FirebaseNotificationService,
  ) {}

  async persist(manager: EntityManager, messageId: string, recipientId: string): Promise<string[]> {
    const rows: { id: string }[] = await manager.query(
      `INSERT INTO chat_push_deliveries(message_id,recipient_id,token_id,token_fingerprint,expires_at)
       SELECT msg.id,$2,p.id,encode(digest(p.token,'sha256'),'hex'),
              least(msg.expires_at,statement_timestamp()+interval '24 hours')
       FROM booking_chat_messages msg JOIN user_push_tokens p ON p.user_id=$2
       WHERE msg.id=$1 AND NOT EXISTS (
         SELECT 1 FROM booking_chat_hidden_participants h
         WHERE h.conversation_id=msg.conversation_id AND h.account_id=$2
       ) ON CONFLICT(message_id,token_id) DO NOTHING RETURNING id`,
      [messageId, recipientId],
    );
    return rows.map(row => row.id);
  }

  async enqueueCreated(ids: string[]): Promise<void> {
    await Promise.all(ids.map(async id => {
      let timeout: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          this.queue.enqueueChat(id),
          new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error('Queue timeout')), 3000); }),
        ]);
      } catch {
        this.logger.warn('Push chat sẽ được phục hồi từ PostgreSQL.');
      } finally { if (timeout) clearTimeout(timeout); }
    }));
  }

  onModuleInit(): void {
    this.timer = setInterval(() => void this.recover(), PUSH_SCAN_MS);
    this.timer.unref();
    void this.recover();
  }

  onModuleDestroy(): void { if (this.timer) clearInterval(this.timer); }

  async recover(): Promise<void> {
    if (this.scanning) return;
    this.scanning = true;
    try {
      const [rows]: [{ id: string }[], number] = await this.db.query(
        `WITH due AS (
           SELECT id FROM chat_push_deliveries
           WHERE (state='PENDING' AND available_at<=now()) OR (state='LEASED' AND lease_until<=now())
           ORDER BY available_at,id LIMIT 100 FOR UPDATE SKIP LOCKED
         )
         UPDATE chat_push_deliveries d SET state='PENDING',fence=NULL,lease_until=NULL,
           available_at=now()+interval '30 seconds'
         FROM due WHERE d.id=due.id RETURNING d.id`,
      );
      await this.enqueueCreated(rows.map(row => row.id));
    } catch {
      this.logger.warn('Chưa phục hồi được push chat.');
    } finally { this.scanning = false; }
  }

  async deliver(id: string): Promise<number | void> {
    const fence = randomUUID();
    const [claimed] = await this.db.query(
      `UPDATE chat_push_deliveries SET state='LEASED',fence=$2,lease_until=now()+interval '120 seconds'
       WHERE id=$1 AND (state='PENDING' OR (state='LEASED' AND lease_until<=now()))
       RETURNING attempts`,
      [id, fence],
    ).then(([rows]) => rows);
    if (!claimed) return;
    if (claimed.attempts >= 5) { await this.finish(id, fence, 'FAILED'); return; }

    // Recheck ownership, unread position and lifecycle immediately before provider delivery.
    const [current] = await this.db.query(
      `SELECT p.token,d.token_id,d.token_fingerprint,d.recipient_id,msg.id AS message_id,
              c.booking_id,c.enrollment_id
       FROM chat_push_deliveries d
       JOIN booking_chat_messages msg ON msg.id=d.message_id
       JOIN booking_chat_conversations c ON c.id=msg.conversation_id
       LEFT JOIN bookings b ON b.id=c.booking_id
       LEFT JOIN trips t ON t.id=b.trip_id
       LEFT JOIN recurring_trip_enrollments e ON e.id=c.enrollment_id
       LEFT JOIN recurring_trip_templates template ON template.id=e.template_id
       JOIN user_push_tokens p ON p.id=d.token_id AND p.user_id=d.recipient_id
         AND encode(digest(p.token,'sha256'),'hex')=d.token_fingerprint
       LEFT JOIN booking_chat_read_positions rp ON rp.conversation_id=c.id AND rp.account_id=d.recipient_id
       WHERE d.id=$1 AND d.fence=$2 AND d.state='LEASED'
         AND NOT EXISTS (SELECT 1 FROM booking_chat_hidden_participants h
           WHERE h.conversation_id=c.id AND h.account_id=d.recipient_id)
         AND d.expires_at>statement_timestamp() AND msg.expires_at>statement_timestamp()
         AND msg.position>coalesce(rp.through_position,0)
         AND d.recipient_id IN (coalesce(b.passenger_id,e.passenger_id),coalesce(t.driver_id,template.owner_id))
         AND (c.send_cutoff_at IS NULL OR c.send_cutoff_at+interval '24 hours'>statement_timestamp())`,
      [id,fence],
    );
    if (!current) { await this.finish(id,fence,'SKIPPED'); return; }
    await this.db.query('UPDATE chat_push_deliveries SET attempts=attempts+1 WHERE id=$1 AND fence=$2', [id,fence]);
    const heartbeat = setInterval(() => {
      void this.db.query(
        "UPDATE chat_push_deliveries SET lease_until=now()+interval '120 seconds' WHERE id=$1 AND fence=$2 AND state='LEASED'",
        [id,fence],
      ).catch(() => {});
    }, 30000);
    heartbeat.unref();
    try {
      const [result] = await this.push.sendToTokens([current.token], {
        title: 'RouteShare', body: 'Bạn có tin nhắn mới',
        data: {
          notificationType: current.enrollment_id ? 'enrollment.chat.message' : 'booking.chat.message',
          messageId: current.message_id, recipientId: current.recipient_id,
          ...(current.enrollment_id ? { recurringEnrollmentId: current.enrollment_id } : { bookingId: current.booking_id }),
        },
      });
      if (result?.status === 'success') { await this.finish(id,fence,'ACCEPTED'); return; }
      if (result?.status === 'invalid') {
        await this.db.query(
          "DELETE FROM user_push_tokens WHERE id=$1 AND user_id=$2 AND encode(digest(token,'sha256'),'hex')=$3",
          [current.token_id,current.recipient_id,current.token_fingerprint],
        );
        await this.finish(id,fence,'SKIPPED');
        return;
      }
      if (result?.status === 'permanent' || claimed.attempts + 1 >= 5) {
        await this.finish(id,fence,'FAILED');
        return;
      }
      return await this.retry(id,fence,Math.max(retryDelay(claimed.attempts+1),result?.retryAfterMs ?? 0));
    } catch {
      if (claimed.attempts+1>=5) await this.finish(id,fence,'FAILED');
      else return await this.retry(id,fence,retryDelay(claimed.attempts+1));
    } finally { clearInterval(heartbeat); }
  }

  private async retry(id: string, fence: string, delay: number): Promise<number> {
    await this.db.query(
      `UPDATE chat_push_deliveries SET state='PENDING',fence=NULL,lease_until=NULL,
       available_at=clock_timestamp()+$3::double precision*interval '1 millisecond'
       WHERE id=$1 AND fence=$2 AND state='LEASED'`,
      [id,fence,delay],
    );
    return delay;
  }

  private async finish(id: string, fence: string, state: string): Promise<void> {
    await this.db.query(
      "UPDATE chat_push_deliveries SET state=$3,fence=NULL,lease_until=NULL WHERE id=$1 AND fence=$2 AND state='LEASED'",
      [id,fence,state],
    );
  }
}
