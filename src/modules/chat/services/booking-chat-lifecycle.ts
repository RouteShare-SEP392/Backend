import type { EntityManager } from 'typeorm';
import { resolveSettings, SETTINGS_REGISTRY } from '../../settings/settings.registry';
import { ChatAccessService } from './chat-access.service';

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

export async function closeBookingChat(
  manager: EntityManager,
  bookingId: string,
  eventAt: Date,
  mode: 'IMMEDIATE' | 'GRACE',
): Promise<void> {
  let cutoff = eventAt;
  if (mode === 'GRACE') {
    const rows = await manager.query(
      'SELECT setting_key AS "settingKey", setting_value AS "settingValue" FROM system_settings WHERE setting_key = $1',
      [SETTINGS_REGISTRY.bookingChatSendGraceMinutes.key],
    );
    const { bookingChatSendGraceMinutes } = resolveSettings(rows);
    cutoff = new ChatAccessService().sendCutoff(eventAt, bookingChatSendGraceMinutes);
  }
  await manager.query(
    'UPDATE booking_chat_conversations SET send_cutoff_at = $2 WHERE booking_id = $1 AND send_cutoff_at IS NULL',
    [bookingId, cutoff],
  );
}
