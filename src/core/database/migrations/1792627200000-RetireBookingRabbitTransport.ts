import { MigrationInterface, QueryRunner } from 'typeorm';

/** Keep legacy tables for audit; refuse cutover while any old message lacks a receipt. */
export class RetireBookingRabbitTransport1792627200000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    const [row] = await r.query(`SELECT count(*)::int AS unresolved FROM outbox_events o
      WHERE o.published_at IS NULL OR NOT EXISTS (
        SELECT 1 FROM message_receipts m
        WHERE m.event_id=o.event_id AND m.consumer_name='booking.notifications.v1')`);
    if (Number(row.unresolved) > 0)
      throw new Error(`Không thể ngừng hệ thống thông báo cũ: còn ${row.unresolved} thông báo chưa xử lý. Hoàn tất hoặc di chuyển dữ liệu trước.`);
    const [counts] = await r.query(`SELECT
      (SELECT count(*) FROM outbox_events)::int AS outbox,
      (SELECT count(*) FROM message_receipts)::int AS receipts,
      (SELECT count(*) FROM message_replays)::int AS replays`);
    if (Number(counts.outbox) === 0 && Number(counts.receipts) === 0 && Number(counts.replays) === 0)
      await r.query('DROP TABLE message_replays,message_receipts,outbox_events');
    // Otherwise retain fully processed legacy rows for audit; no live code reads them.
  }
  async down(r: QueryRunner): Promise<void> {
    await r.query(`
      CREATE TABLE IF NOT EXISTS outbox_events (
        event_id uuid PRIMARY KEY, event_name text NOT NULL, aggregate_id uuid NOT NULL,
        aggregate_version integer NOT NULL CHECK (aggregate_version > 0), envelope jsonb NOT NULL,
        occurred_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        published_at timestamptz, attempts integer NOT NULL DEFAULT 0,
        next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        lease_owner uuid, lease_until timestamptz, last_error text
      );
      CREATE INDEX IF NOT EXISTS outbox_pending_idx ON outbox_events(next_attempt_at,created_at)
        WHERE published_at IS NULL;
      CREATE TABLE IF NOT EXISTS message_receipts (
        consumer_name text NOT NULL,event_id uuid NOT NULL,
        processed_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(consumer_name,event_id)
      );
      CREATE TABLE IF NOT EXISTS message_replays (
        id uuid PRIMARY KEY,source_queue text NOT NULL,event_id uuid NOT NULL,
        operator_id uuid NOT NULL,reason text NOT NULL,
        requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),outcome text NOT NULL DEFAULT 'PENDING'
      );
    `);
  }
}
