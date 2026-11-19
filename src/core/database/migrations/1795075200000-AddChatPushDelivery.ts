import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddChatPushDelivery1795075200000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`
      CREATE INDEX IF NOT EXISTS booking_chat_messages_sender_time_idx
        ON booking_chat_messages(sender_id,created_at) WHERE sender_id IS NOT NULL;
      CREATE TABLE chat_push_deliveries (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        message_id uuid NOT NULL REFERENCES booking_chat_messages(id) ON DELETE CASCADE,
        recipient_id uuid NOT NULL REFERENCES users(id),
        token_id uuid NOT NULL,
        token_fingerprint text NOT NULL,
        state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','LEASED','ACCEPTED','SKIPPED','FAILED')),
        attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
        available_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        lease_until timestamptz,
        fence uuid,
        UNIQUE(message_id, token_id)
      );
      CREATE INDEX chat_push_delivery_due ON chat_push_deliveries(available_at, id) WHERE state IN ('PENDING','LEASED');
      INSERT INTO chat_push_deliveries(message_id,recipient_id,token_id,token_fingerprint,attempts,expires_at)
      SELECT msg.id,n.recipient_id,p.id,encode(digest(p.token,'sha256'),'hex'),
             coalesce(d.attempts,0),least(o.expires_at,msg.expires_at)
      FROM notifications n
      JOIN notification_push_outbox o ON o.notification_id=n.id
      JOIN booking_chat_messages msg ON msg.id=n.event_id
      JOIN user_push_tokens p ON p.user_id=n.recipient_id
      LEFT JOIN notification_push_devices d ON d.notification_id=n.id AND d.token_id=p.id
      WHERE n.notification_type IN ('booking.chat.message','enrollment.chat.message')
        AND o.state IN ('PENDING','LEASED') AND o.expires_at>now()
        AND p.created_at<=o.created_at AND p.updated_at<=o.created_at
        AND (d.token_id IS NULL AND NOT o.devices_snapshotted OR d.state='PENDING')
        AND coalesce(d.attempts,0)<5
      ON CONFLICT DO NOTHING;
      DELETE FROM notification_push_replays WHERE notification_id IN (
        SELECT id FROM notifications WHERE notification_type IN ('booking.chat.message','enrollment.chat.message')
      );
      DELETE FROM notifications WHERE notification_type IN ('booking.chat.message','enrollment.chat.message');
    `);
  }

  async down(r: QueryRunner): Promise<void> {
    const [row] = await r.query('SELECT EXISTS(SELECT 1 FROM chat_push_deliveries) AS populated');
    if (row.populated) throw new Error('Cần bảo toàn lịch sử push chat trước khi hoàn tác.');
    await r.query('DROP TABLE chat_push_deliveries');
  }
}
