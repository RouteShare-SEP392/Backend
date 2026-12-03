import { MigrationInterface, QueryRunner } from 'typeorm';

export class TrackManualTopupChecks1795161626000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(
      'ALTER TABLE driver_wallet_topups ADD COLUMN manual_check_at timestamptz',
    );
  }

  async down(runner: QueryRunner) {
    await runner.query(
      'ALTER TABLE driver_wallet_topups DROP COLUMN manual_check_at',
    );
  }
}
