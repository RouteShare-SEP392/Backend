import { ChatUpdatesService } from './chat-updates.service';
import { ChatPushDeliveryService } from '../../notifications/services/chat-push-delivery.service';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { DataSource, EntityManager } from 'typeorm';
import { SettingsService } from '../../settings/services/settings.service';
import type { BookingChatMessage } from '../dto/booking-chat-history.dto';
import { ChatAccessService } from './chat-access.service';

type LockedChat = { bookingId: string | null; enrollmentId: string | null; driverId: string; passengerId: string; cutoff: Date | null };

const MESSAGE_FIELDS = 'id, position::text AS position, sender_id AS "senderId", body, milestone, created_at AS "createdAt"';

@Injectable()
export class ChatMessageService {
  private readonly access = new ChatAccessService();

  constructor(
    private readonly db: DataSource,
    private readonly settings: SettingsService,
    private readonly delivery: ChatPushDeliveryService,
    private readonly updates: ChatUpdatesService,
  ) {}

  async hideForMe(actor: string, conversationId: string): Promise<boolean> {
    const subjectId = await this.db.transaction(async (manager) => {
      const chat = await this.lockChat(manager, actor, conversationId);
      if (this.access.resolve([chat.driverId, chat.passengerId], actor, chat.cutoff, await this.clock(manager)) === 'NONE') {
        throw this.notFound();
      }
      await manager.query(
        `INSERT INTO booking_chat_hidden_participants (conversation_id, account_id)
         VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [conversationId, actor],
      );
      return chat.bookingId ?? chat.enrollmentId;
    });
    if (subjectId) this.updates.notify(subjectId);
    return true;
  }

  async send(actor: string, conversationId: string, requestId: string, text: string): Promise<BookingChatMessage> {
    const body = text.trim();
    if (!isUUID(requestId) || !body || body.length > 2000 || body.includes('\0')) {
      throw new BadRequestException('Tin nhắn không hợp lệ.');
    }

    const result = await this.db.transaction(async (manager) => {
      const chat = await this.lockChat(manager, actor, conversationId);
      await this.assertVisible(manager, actor, conversationId);
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`chat-send:${actor}`]);
      const now = await this.clock(manager);
      const access = this.access.resolve([chat.driverId, chat.passengerId], actor, chat.cutoff, now);
      if (access === 'NONE') throw this.notFound();

      const [existing] = await manager.query(
        `SELECT ${MESSAGE_FIELDS}, expires_at AS "expiresAt"
         FROM booking_chat_messages
         WHERE conversation_id = $1 AND sender_id = $2 AND client_request_id = $3`,
        [conversationId, actor, requestId],
      );
      if (existing) {
        if (existing.body !== body) throw new ConflictException('Mã gửi đã được sử dụng.');
        if (existing.expiresAt <= now) throw this.notFound();
        return { message: existing, notices: [], bookingId: null };
      }
      if (access !== 'SEND') throw new ConflictException('Cuộc trò chuyện đã đóng.');

      const [{ sent }] = await manager.query(
        `SELECT count(*)::int AS sent FROM booking_chat_messages
         WHERE sender_id = $1 AND created_at > $2::timestamptz - interval '30 seconds'`,
        [actor, now],
      );
      if (sent >= 10) throw new HttpException('Bạn gửi quá nhanh. Vui lòng thử lại sau ít giây.', 429);

      const { chatMessageRetentionDays } = await this.settings.getAppSettings(manager);
      const [message] = await manager.query(
        `INSERT INTO booking_chat_messages
           (conversation_id, sender_id, client_request_id, body, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $5::timestamptz + $6::int * interval '24 hours')
         RETURNING ${MESSAGE_FIELDS}`,
        [conversationId, actor, requestId, body, now, chatMessageRetentionDays],
      );
      const recipientId = actor === chat.driverId ? chat.passengerId : chat.driverId;
      const notices = await this.delivery.persist(manager, message.id, recipientId);
      return { message, notices, bookingId: chat.bookingId ?? chat.enrollmentId };
    });
    if (result.bookingId) this.updates.notify(result.bookingId);
    if (result.notices.length) await this.delivery.enqueueCreated(result.notices);
    return result.message;
  }

  async markRead(actor: string, conversationId: string, messageId: string): Promise<boolean> {
    if (!isUUID(messageId)) throw this.notFound();
    const bookingId = await this.db.transaction(async (manager) => {
      const chat = await this.lockChat(manager, actor, conversationId);
      await this.assertVisible(manager, actor, conversationId);
      const now = await this.clock(manager);
      if (this.access.resolve([chat.driverId, chat.passengerId], actor, chat.cutoff, now) === 'NONE') {
        throw this.notFound();
      }
      const rows = await manager.query(
        `WITH updated AS (
           INSERT INTO booking_chat_read_positions (conversation_id, account_id, through_position)
           SELECT conversation_id, $2, position FROM booking_chat_messages
           WHERE conversation_id = $1 AND id = $3 AND expires_at > $4
           ON CONFLICT (conversation_id, account_id) DO UPDATE
           SET through_position = excluded.through_position
           WHERE booking_chat_read_positions.through_position < excluded.through_position
           RETURNING through_position
         )
         SELECT EXISTS(SELECT 1 FROM updated) AS changed,
                EXISTS(SELECT 1 FROM booking_chat_messages
                  WHERE conversation_id = $1 AND id = $3 AND expires_at > $4) AS valid`,
        [conversationId, actor, messageId, now],
      );
      if (!rows[0]?.valid) throw this.notFound();
      return rows[0].changed ? chat.bookingId ?? chat.enrollmentId : null;
    });
    if (bookingId) this.updates.notify(bookingId);
    return true;
  }

  private async lockChat(manager: EntityManager, actor: string, conversationId: string): Promise<LockedChat> {
    if (!isUUID(conversationId)) throw this.notFound();
    const [row] = await manager.query(
      `SELECT b.id AS "bookingId", e.id AS "enrollmentId",
              coalesce(t.driver_id, template.owner_id) AS "driverId",
              coalesce(b.passenger_id, e.passenger_id) AS "passengerId", c.send_cutoff_at AS cutoff
       FROM booking_chat_conversations c
       LEFT JOIN bookings b ON b.id = c.booking_id
       LEFT JOIN trips t ON t.id = b.trip_id
       LEFT JOIN recurring_trip_enrollments e ON e.id = c.enrollment_id
       LEFT JOIN recurring_trip_templates template ON template.id = e.template_id
       WHERE c.id = $1 AND $2::uuid IN (
         coalesce(b.passenger_id, e.passenger_id), coalesce(t.driver_id, template.owner_id)
       )
       FOR UPDATE OF c`,
      [conversationId, actor],
    );
    if (!row) throw this.notFound();
    return row;
  }

  private async clock(manager: EntityManager): Promise<Date> {
    const [{ now }] = await manager.query('SELECT clock_timestamp() AS now');
    return now;
  }

  private async assertVisible(manager: EntityManager, actor: string, conversationId: string) {
    const hidden = await manager.query(
      'SELECT 1 FROM booking_chat_hidden_participants WHERE conversation_id = $1 AND account_id = $2',
      [conversationId, actor],
    );
    if (hidden.length) throw this.notFound();
  }

  private notFound(): NotFoundException {
    return new NotFoundException('Không tìm thấy cuộc trò chuyện.');
  }
}
