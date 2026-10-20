import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBookingMessaging1792368000000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`
      CREATE TABLE outbox_events (
        event_id uuid PRIMARY KEY, event_name text NOT NULL, aggregate_id uuid NOT NULL,
        aggregate_version integer NOT NULL CHECK (aggregate_version > 0), envelope jsonb NOT NULL,
        occurred_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        published_at timestamptz, attempts integer NOT NULL DEFAULT 0,
        next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        lease_owner uuid, lease_until timestamptz, last_error text
      );
      CREATE INDEX outbox_pending_idx ON outbox_events(next_attempt_at, created_at) WHERE published_at IS NULL;
      CREATE TABLE message_receipts (
        consumer_name text NOT NULL, event_id uuid NOT NULL,
        processed_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(consumer_name,event_id)
      );
      CREATE TABLE notifications (
        id uuid PRIMARY KEY, event_id uuid NOT NULL, recipient_id uuid NOT NULL,
        notification_type text NOT NULL, booking_id uuid NOT NULL, aggregate_version integer NOT NULL,
        title text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), read_at timestamptz,
        UNIQUE(event_id,recipient_id,notification_type)
      );
      CREATE INDEX notification_inbox_idx ON notifications(recipient_id,created_at DESC,id DESC);
      CREATE TABLE push_requests (
        event_id uuid PRIMARY KEY, notification_id uuid NOT NULL REFERENCES notifications(id),
        targets_initialized boolean NOT NULL DEFAULT false, lease_owner uuid, lease_until timestamptz,
        completed_at timestamptz
      );
      CREATE TABLE push_deliveries (
        id uuid PRIMARY KEY, notification_id uuid NOT NULL REFERENCES notifications(id), device_token_id uuid NOT NULL,
        status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SENT','SKIPPED_INVALID','SKIPPED_OWNERSHIP','SKIPPED_MISSING')),
        attempts integer NOT NULL DEFAULT 0, sent_at timestamptz, last_error text,
        UNIQUE(notification_id,device_token_id)
      );
      CREATE TABLE message_replays (
        id uuid PRIMARY KEY, source_queue text NOT NULL, event_id uuid NOT NULL,
        operator_id uuid NOT NULL, reason text NOT NULL, requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        outcome text NOT NULL DEFAULT 'PENDING'
      );
    `);
  }
  async down(r: QueryRunner): Promise<void> {
    await r.query('DROP TABLE message_replays,push_deliveries,push_requests,notifications,message_receipts,outbox_events');
  }
}
