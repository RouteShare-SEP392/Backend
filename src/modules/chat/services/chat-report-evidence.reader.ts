import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { BookingChatMessage } from '../dto/booking-chat-history.dto';

@Injectable()
export class ChatReportEvidenceReader {
  constructor(private readonly db: DataSource) {}

  list(
    subject: { bookingId: string | null; enrollmentId: string | null },
    reportedAt: Date,
    messageBefore?: string,
  ): Promise<BookingChatMessage[]> {
    return this.db.query(
      `SELECT msg.id, msg.position::text, msg.sender_id AS "senderId", msg.body, msg.milestone,
              msg.created_at AS "createdAt"
       FROM booking_chat_messages msg
       JOIN booking_chat_conversations chat ON chat.id = msg.conversation_id
       WHERE ${subject.enrollmentId ? 'chat.enrollment_id' : 'chat.booking_id'} = $1 AND msg.expires_at > statement_timestamp()
         AND msg.created_at <= $3
         AND ($2::uuid IS NULL OR msg.position < (
           SELECT position FROM booking_chat_messages
           WHERE id = $2 AND conversation_id = chat.id
         ))
       ORDER BY msg.position DESC LIMIT 50`,
      [subject.enrollmentId ?? subject.bookingId, messageBefore ?? null, reportedAt],
    );
  }
}
