import { MigrationInterface, QueryRunner } from 'typeorm';

export class ScheduleWalletPayouts1795161625000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`ALTER TABLE driver_wallet_withdrawals
      ADD COLUMN next_check_at timestamptz NOT NULL DEFAULT now(),
      ADD COLUMN first_submission_at timestamptz,
      ADD COLUMN provider_payout_id text UNIQUE,
      ADD COLUMN bank_reference text,
      ADD COLUMN settled_at timestamptz;
      CREATE INDEX driver_wallet_payout_due ON driver_wallet_withdrawals(next_check_at, id)
      WHERE status IN ('QUEUED', 'PROCESSING')`);
  }
  async down(runner: QueryRunner) {
    await runner.query(`ALTER TABLE driver_wallet_withdrawals DROP COLUMN next_check_at,
      DROP COLUMN first_submission_at, DROP COLUMN provider_payout_id,
      DROP COLUMN bank_reference, DROP COLUMN settled_at`);
  }
}
