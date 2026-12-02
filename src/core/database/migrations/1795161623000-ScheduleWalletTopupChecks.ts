import { MigrationInterface, QueryRunner } from 'typeorm';

export class ScheduleWalletTopupChecks1795161623000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`ALTER TABLE driver_wallet_topups
      ADD COLUMN next_check_at timestamptz DEFAULT (now() + interval '2 minutes'),
      ADD COLUMN check_attempts integer NOT NULL DEFAULT 0,
      ADD COLUMN provider_status text`);
    await runner.query(`CREATE INDEX driver_wallet_topup_due
      ON driver_wallet_topups(next_check_at, id)
      WHERE credited_at IS NULL AND payment_link_id IS NOT NULL`);
  }

  async down(runner: QueryRunner) {
    await runner.query(`ALTER TABLE driver_wallet_topups
      DROP COLUMN next_check_at, DROP COLUMN check_attempts, DROP COLUMN provider_status`);
  }
}
