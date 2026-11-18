import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { DataSource } from 'typeorm';
import type { BookingChatHistory, BookingChatMessage } from '../dto/booking-chat-history.dto';

type HistoryRow = Omit<BookingChatMessage, 'id' | 'position'> & {
  id: string | null;
  position: string | null;
  conversationId: string;
  canSend: boolean;
  accessRemainingMs: number | null;
  sendRemainingMs: number | null;
  unreadCount: number;
  counterpartName: string;
  departureTime: Date;
  plannedPickupTime: Date;
};

@Injectable()
export class ChatHistoryService {
  constructor(private readonly db: DataSource) {}

  async list(actor: string, bookingId: string, first: number, before?: string, after?: string): Promise<BookingChatHistory> {
    if (!isUUID(bookingId)) throw new NotFoundException('Không tìm thấy cuộc trò chuyện.');
    if (!Number.isInteger(first) || first < 1 || first > 50 ||
        (before != null && after != null) || [before, after].some(cursor => cursor != null && (!/^[0-9]{1,19}$/.test(cursor) || BigInt(cursor) > 9223372036854775807n))) {
      throw new BadRequestException('Tham số tải tin nhắn không hợp lệ.');
    }

    const rows: HistoryRow[] = await this.db.query(
      `SELECT c.id AS "conversationId", counterpart.full_name AS "counterpartName",
              t.departure_time AS "departureTime", b.planned_pickup_time AS "plannedPickupTime",
              (c.send_cutoff_at IS NULL OR c.send_cutoff_at > statement_timestamp()) AS "canSend",
              (SELECT count(*)::int FROM booking_chat_messages unread
               WHERE unread.conversation_id = c.id AND unread.sender_id <> $2
                 AND unread.expires_at > statement_timestamp()
                 AND unread.position > coalesce(r.through_position, 0)) AS "unreadCount",
              CASE WHEN c.send_cutoff_at IS NOT NULL THEN LEAST(extract(epoch FROM (c.send_cutoff_at + interval '24 hours' - statement_timestamp())) * 1000, 2147483647)::int END AS "accessRemainingMs",
              CASE WHEN c.send_cutoff_at IS NOT NULL THEN LEAST(extract(epoch FROM (c.send_cutoff_at - statement_timestamp())) * 1000, 2147483647)::int END AS "sendRemainingMs",
              m.id, m.position::text, m.sender_id AS "senderId", m.body,
              m.milestone, m.created_at AS "createdAt"
       FROM booking_chat_conversations c
       JOIN bookings b ON b.id = c.booking_id
       JOIN trips t ON t.id = b.trip_id
       JOIN users counterpart ON counterpart.id = CASE WHEN b.passenger_id = $2::uuid
         THEN t.driver_id ELSE b.passenger_id END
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
       WHERE b.id = $1 AND $2::uuid IN (b.passenger_id, t.driver_id)
         AND (c.send_cutoff_at IS NULL OR c.send_cutoff_at + interval '24 hours' > statement_timestamp())
       ORDER BY CASE WHEN $5::bigint IS NOT NULL THEN m.position END ASC,
                m.position DESC`,
      [bookingId, actor, before ?? null, first + 1, after ?? null],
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
      departureTime: conversation.departureTime,
      plannedPickupTime: conversation.plannedPickupTime,
      unreadCount: conversation.unreadCount,
      nextCursor: rows.length > first ? page[page.length - 1].position : null,
      messages: page.flatMap(({ id, position, senderId, body, milestone, createdAt }) =>
        id && position ? [{ id, position, senderId, body, milestone, createdAt }] : [],
      ),
    };
  }
}
