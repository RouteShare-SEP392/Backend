import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { DataSource } from 'typeorm';
import { StorageService } from '../../../core/storage/storage.service';
import type { BookingChatHistory, BookingChatMessage, ChatInboxItem } from '../dto/booking-chat-history.dto';

type HistoryRow = Omit<BookingChatMessage, 'id' | 'position'> & {
  id: string | null;
  position: string | null;
  conversationId: string;
  canSend: boolean;
  accessRemainingMs: number | null;
  sendRemainingMs: number | null;
  unreadCount: number;
  approvedWeekdays: number[] | null;
  pickupLabel: string | null;
  dropoffLabel: string | null;
  counterpartName: string;
  counterpartId: string;
  storedAvatar: string | null;
  counterpartIsDriver: boolean;
  departureTime: Date | null;
  plannedPickupTime: Date | null;
};

@Injectable()
export class ChatHistoryService {
  constructor(private readonly db: DataSource, private readonly storage: StorageService) {}

  private async avatarUrl(id: string, storedAvatar: string | null) {
    if (!storedAvatar) return null;
    return this.storage.isGoogleAvatar(storedAvatar)
      ? storedAvatar
      : this.storage.getReadSasUrl(storedAvatar, id, 'AVATAR').catch(() => null);
  }

  async unreadCount(actor: string): Promise<number> {
    const [row] = await this.db.query(
      `SELECT count(*)::int AS count
       FROM booking_chat_conversations c
       LEFT JOIN bookings b ON b.id = c.booking_id
       LEFT JOIN trips t ON t.id = b.trip_id
       LEFT JOIN recurring_trip_enrollments e ON e.id = c.enrollment_id
       LEFT JOIN recurring_trip_templates template ON template.id = e.template_id
       LEFT JOIN booking_chat_read_positions r ON r.conversation_id = c.id AND r.account_id = $1
       JOIN booking_chat_messages m ON m.conversation_id = c.id
         AND m.sender_id <> $1 AND m.expires_at > statement_timestamp()
         AND m.position > coalesce(r.through_position, 0)
       WHERE $1::uuid IN (b.passenger_id, t.driver_id, e.passenger_id, template.owner_id)
         AND NOT EXISTS (SELECT 1 FROM booking_chat_hidden_participants h WHERE h.conversation_id = c.id AND h.account_id = $1)
         AND (c.send_cutoff_at IS NULL OR c.send_cutoff_at + interval '24 hours' > statement_timestamp())`,
      [actor],
    );
    return row.count;
  }

  async inbox(actor: string, offset: number): Promise<ChatInboxItem[]> {
    if (!Number.isInteger(offset) || offset < 0) {
      throw new BadRequestException('Vị trí tải cuộc trò chuyện không hợp lệ.');
    }
    const rows: (Omit<ChatInboxItem, 'avatarUrl'> & {
      counterpartId: string;
      storedAvatar: string | null;
    })[] = await this.db.query(
      `SELECT c.id, c.booking_id AS "bookingId", c.enrollment_id AS "enrollmentId",
              counterpart.full_name AS name, latest.body AS "lastMessage",
              counterpart.id AS "counterpartId", counterpart.avatar_url AS "storedAvatar",
              (counterpart.id = coalesce(t.driver_id, template.owner_id)) AS "counterpartIsDriver",
              (c.enrollment_id IS NOT NULL OR EXISTS (
                SELECT 1 FROM recurring_trip_occurrences o WHERE o.current_trip_id = b.trip_id
                UNION ALL SELECT 1 FROM recurring_trip_enrollment_occurrences reo WHERE reo.booking_id = b.id
                UNION ALL SELECT 1 FROM trip_changes tc WHERE tc.trip_id = b.trip_id
                  AND tc.before_values#>>'{recurring,templateId}' IS NOT NULL
              )) AS "isRecurring",
              (latest.sender_id = $1::uuid) AS "lastMessageFromMe",
              latest.created_at AS "lastMessageAt",
              (SELECT count(*)::int FROM booking_chat_messages unread
               WHERE unread.conversation_id = c.id AND unread.sender_id <> $1::uuid
                 AND unread.expires_at > statement_timestamp()
                 AND unread.position > coalesce(r.through_position, 0)) AS "unreadCount"
       FROM booking_chat_conversations c
       LEFT JOIN bookings b ON b.id = c.booking_id
       LEFT JOIN trips t ON t.id = b.trip_id
       LEFT JOIN recurring_trip_enrollments e ON e.id = c.enrollment_id
       LEFT JOIN recurring_trip_templates template ON template.id = e.template_id
       JOIN users counterpart ON counterpart.id = CASE
         WHEN b.passenger_id = $1::uuid THEN t.driver_id
         WHEN t.driver_id = $1::uuid THEN b.passenger_id
         WHEN e.passenger_id = $1::uuid THEN template.owner_id
         WHEN template.owner_id = $1::uuid THEN e.passenger_id
       END
       LEFT JOIN booking_chat_read_positions r ON r.conversation_id = c.id AND r.account_id = $1
       JOIN LATERAL (
         SELECT body, sender_id, created_at
         FROM booking_chat_messages
         WHERE conversation_id = c.id AND sender_id IS NOT NULL AND body IS NOT NULL
           AND expires_at > statement_timestamp()
         ORDER BY position DESC
         LIMIT 1
       ) latest ON true
       WHERE (c.send_cutoff_at IS NULL OR c.send_cutoff_at + interval '24 hours' > statement_timestamp())
         AND NOT EXISTS (SELECT 1 FROM booking_chat_hidden_participants h WHERE h.conversation_id = c.id AND h.account_id = $1)
       ORDER BY latest.created_at DESC, c.id DESC
       LIMIT 30 OFFSET $2`,
      [actor, offset],
    );
    return Promise.all(rows.map(async ({ counterpartId, storedAvatar, ...item }) => ({
      ...item,
      avatarUrl: await this.avatarUrl(counterpartId, storedAvatar),
    })));
  }

  async list(actor: string, bookingId: string, first: number, before?: string, after?: string): Promise<BookingChatHistory> {
    return this.listSubject(actor, bookingId, first, before, after, 'BOOKING');
  }

  async listEnrollment(actor: string, enrollmentId: string, first: number, before?: string, after?: string): Promise<BookingChatHistory> {
    return this.listSubject(actor, enrollmentId, first, before, after, 'ENROLLMENT');
  }

  private async listSubject(
    actor: string, subjectId: string, first: number, before: string | undefined,
    after: string | undefined, kind: 'BOOKING' | 'ENROLLMENT',
  ): Promise<BookingChatHistory> {
    if (!isUUID(subjectId)) throw new NotFoundException('Không tìm thấy cuộc trò chuyện.');
    if (!Number.isInteger(first) || first < 1 || first > 50 ||
        (before != null && after != null) || [before, after].some(cursor => cursor != null && (!/^[0-9]{1,19}$/.test(cursor) || BigInt(cursor) > 9223372036854775807n))) {
      throw new BadRequestException('Tham số tải tin nhắn không hợp lệ.');
    }

    const rows: HistoryRow[] = await this.db.query(
      `SELECT c.id AS "conversationId", counterpart.full_name AS "counterpartName",
              counterpart.id AS "counterpartId", counterpart.avatar_url AS "storedAvatar",
              (counterpart.id = ${kind === 'BOOKING' ? 't.driver_id' : 'template.owner_id'}) AS "counterpartIsDriver",
              ${kind === 'BOOKING' ? 't.departure_time' : 'NULL'} AS "departureTime", ${kind === 'BOOKING' ? 'b.planned_pickup_time' : 'NULL'} AS "plannedPickupTime", ${kind === 'BOOKING' ? 'NULL' : "e.approved_scope->'weekdays'"} AS "approvedWeekdays",
              (c.send_cutoff_at IS NULL OR c.send_cutoff_at > statement_timestamp()) AS "canSend",
              ${kind === 'ENROLLMENT' ? "e.approved_scope->>'pickupLabel'" : 'NULL'} AS "pickupLabel",
              ${kind === 'ENROLLMENT' ? "e.approved_scope->>'dropoffLabel'" : 'NULL'} AS "dropoffLabel",
              (SELECT count(*)::int FROM booking_chat_messages unread
               WHERE unread.conversation_id = c.id AND unread.sender_id <> $2
                 AND unread.expires_at > statement_timestamp()
                 AND unread.position > coalesce(r.through_position, 0)) AS "unreadCount",
              CASE WHEN c.send_cutoff_at IS NOT NULL THEN LEAST(extract(epoch FROM (c.send_cutoff_at + interval '24 hours' - statement_timestamp())) * 1000, 2147483647)::int END AS "accessRemainingMs",
              CASE WHEN c.send_cutoff_at IS NOT NULL THEN LEAST(extract(epoch FROM (c.send_cutoff_at - statement_timestamp())) * 1000, 2147483647)::int END AS "sendRemainingMs",
              m.id, m.position::text, m.sender_id AS "senderId", m.body,
              m.milestone, m.created_at AS "createdAt"
       FROM booking_chat_conversations c
       ${kind === 'BOOKING'
         ? `JOIN bookings b ON b.id = c.booking_id
            JOIN trips t ON t.id = b.trip_id
            JOIN users counterpart ON counterpart.id = CASE WHEN b.passenger_id = $2::uuid THEN t.driver_id ELSE b.passenger_id END`
         : `JOIN recurring_trip_enrollments e ON e.id = c.enrollment_id
            JOIN recurring_trip_templates template ON template.id = e.template_id
            JOIN users counterpart ON counterpart.id = CASE WHEN e.passenger_id = $2::uuid THEN template.owner_id ELSE e.passenger_id END`}
       LEFT JOIN booking_chat_read_positions r ON r.conversation_id = c.id AND r.account_id = $2
       LEFT JOIN LATERAL (
         SELECT id, position, sender_id, body, milestone, created_at
         FROM booking_chat_messages
         WHERE conversation_id = c.id AND expires_at > statement_timestamp()
           AND ($3::bigint IS NULL OR position < $3)
           AND ($5::bigint IS NULL OR position > $5)
         ORDER BY CASE WHEN $5::bigint IS NOT NULL THEN position END ASC,
                  position DESC
         LIMIT $4
       ) m ON true
       WHERE ${kind === 'BOOKING' ? 'b.id' : 'e.id'} = $1
         AND NOT EXISTS (SELECT 1 FROM booking_chat_hidden_participants h WHERE h.conversation_id = c.id AND h.account_id = $2)
         AND $2::uuid IN (${kind === 'BOOKING' ? 'b.passenger_id, t.driver_id' : 'e.passenger_id, template.owner_id'})
         AND (c.send_cutoff_at IS NULL OR c.send_cutoff_at + interval '24 hours' > statement_timestamp())
       ORDER BY CASE WHEN $5::bigint IS NOT NULL THEN m.position END ASC,
                m.position DESC`,
      [subjectId, actor, before ?? null, first + 1, after ?? null],
    );
    const conversation = rows[0];
    if (!conversation) throw new NotFoundException('Không tìm thấy cuộc trò chuyện.');

    const page = rows.slice(0, first);
    return {
      conversationId: conversation.conversationId,
      canSend: conversation.canSend,
      accessRemainingMs: conversation.accessRemainingMs,
      sendRemainingMs: conversation.sendRemainingMs,
      counterpartName: conversation.counterpartName,
      counterpartAvatarUrl: await this.avatarUrl(conversation.counterpartId, conversation.storedAvatar),
      counterpartIsDriver: conversation.counterpartIsDriver,
      departureTime: conversation.departureTime,
      plannedPickupTime: conversation.plannedPickupTime,
      unreadCount: conversation.unreadCount,
      approvedWeekdays: conversation.approvedWeekdays,
      pickupLabel: conversation.pickupLabel,
      dropoffLabel: conversation.dropoffLabel,
      nextCursor: rows.length > first ? page[page.length - 1].position : null,
      messages: page.flatMap(({ id, position, senderId, body, milestone, createdAt }) =>
        id && position ? [{ id, position, senderId, body, milestone, createdAt }] : [],
      ),
    };
  }
}
