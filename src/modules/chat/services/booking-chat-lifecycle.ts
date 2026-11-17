import type { EntityManager } from 'typeorm';

export async function openBookingChat(
  manager: EntityManager,
  bookingId: string,
  confirmedAt: Date,
  retentionDays: number,
): Promise<void> {
  await manager.query(
    `WITH opened AS (
       INSERT INTO booking_chat_conversations (booking_id, created_at)
       VALUES ($1, $2)
       ON CONFLICT (booking_id) DO NOTHING
       RETURNING id
     )
     INSERT INTO booking_chat_messages (conversation_id, milestone, created_at, expires_at)
     SELECT id, 'BOOKING_CONFIRMED', $2, $2::timestamptz + $3::integer * interval '24 hours'
     FROM opened
     ON CONFLICT (conversation_id, milestone) DO NOTHING`,
    [bookingId, confirmedAt, retentionDays],
  );
}

export async function recordBookingChatTripStart(
  manager: EntityManager,
  tripId: string,
  startedAt: Date,
  retentionDays: number,
): Promise<void> {
  await manager.query(
    `INSERT INTO booking_chat_messages (conversation_id, milestone, created_at, expires_at)
     SELECT c.id, 'TRIP_STARTED', $2, $2::timestamptz + $3::integer * interval '24 hours'
     FROM bookings b
     JOIN booking_chat_conversations c ON c.booking_id = b.id
     WHERE b.trip_id = $1 AND b.status = 'CONFIRMED'
     ON CONFLICT (conversation_id, milestone) DO NOTHING`,
    [tripId, startedAt, retentionDays],
  );
}
