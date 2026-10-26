import { MigrationInterface, QueryRunner } from "typeorm";

export class AddNotificationPushOutbox1793155200000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`CREATE TABLE notification_push_outbox (
      notification_id uuid PRIMARY KEY REFERENCES notifications(id) ON DELETE CASCADE,
      state text NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','LEASED','ACCEPTED','NO_DEVICE','SKIPPED','FAILED','EXPIRED')),
      available_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
      dispatch_until timestamptz, lease_until timestamptz, fence uuid, generation integer NOT NULL DEFAULT 0,
      devices_snapshotted boolean NOT NULL DEFAULT false, last_error_code text,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX notification_push_due ON notification_push_outbox(available_at,notification_id) WHERE state='PENDING';
    CREATE INDEX notification_push_abandoned ON notification_push_outbox(lease_until) WHERE state='LEASED';
    CREATE TABLE notification_push_devices (
      notification_id uuid NOT NULL REFERENCES notification_push_outbox(notification_id) ON DELETE CASCADE,
      token_id uuid NOT NULL, token_fingerprint text NOT NULL,
      state text NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','ACCEPTED','INVALID','SKIPPED','FAILED')),
      attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
      last_error_code text, updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(notification_id,token_id)
    );
    CREATE TABLE notification_push_replays (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), notification_id uuid NOT NULL REFERENCES notification_push_outbox(notification_id),
      actor_id uuid NOT NULL REFERENCES users(id), reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
      generation integer NOT NULL, device_outcomes jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now()
    );`);
  }
  async down(r: QueryRunner): Promise<void> {
    const [row] = await r.query(
      `SELECT EXISTS(SELECT 1 FROM notification_push_outbox) AS populated`,
    );
    if (row.populated)
      throw new Error(
        "Còn lịch sử gửi thông báo; cần lưu trữ trước khi hoàn tác.",
      );
    await r.query(
      "DROP TABLE notification_push_replays; DROP TABLE notification_push_devices; DROP TABLE notification_push_outbox",
    );
  }
}
