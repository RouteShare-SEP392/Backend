import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAccountLocks1795161645000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE account_locks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id),
        state varchar(16) NOT NULL CHECK (state IN ('PENDING','LOCKED','CANCELLED','UNLOCKED')),
        reason varchar(500) NOT NULL CHECK (length(btrim(reason)) > 0),
        requested_by uuid REFERENCES users(id),
        requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        locked_at timestamptz,
        ended_by uuid REFERENCES users(id),
        ended_at timestamptz,
        end_reason varchar(500),
        CHECK ((state IN ('LOCKED','UNLOCKED')) = (locked_at IS NOT NULL)),
        CHECK ((state IN ('CANCELLED','UNLOCKED')) = (ended_at IS NOT NULL))
      );
      CREATE UNIQUE INDEX account_locks_one_open ON account_locks(user_id) WHERE state IN ('PENDING','LOCKED');
      CREATE INDEX account_locks_history ON account_locks(user_id, requested_at DESC);

      -- Accounts suspended by hand need an open lock, otherwise no admin could unlock them.
      INSERT INTO account_locks(user_id, state, reason, locked_at)
        SELECT id, 'LOCKED', 'Tài khoản đã bị khoá trước khi có lịch sử khoá.', clock_timestamp()
        FROM users WHERE status = 'SUSPENDED';

      ALTER TABLE notifications ADD COLUMN account_lock_id uuid REFERENCES account_locks(id);
      ALTER TABLE notifications DROP CONSTRAINT notifications_subject_check;
      ALTER TABLE notifications ADD CONSTRAINT notifications_subject_check CHECK (
        num_nonnulls(booking_id, trip_id, recurring_template_id, recurring_enrollment_id,
          recurring_management_id, support_case_id, wallet_owner_id, account_lock_id) = 1
        AND (recurring_management_id IS NULL OR recurring_management_id = recipient_id)
        AND (wallet_owner_id IS NULL OR wallet_owner_id = recipient_id)
      );
    `);
  }

  async down(): Promise<void> {
    throw new Error('Account lock history must be retained.');
  }
}
