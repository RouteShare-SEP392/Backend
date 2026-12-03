import type { MigrationInterface, QueryRunner } from "typeorm";

export class TrackWalletPayoutSubmission1795161627000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE driver_wallet_withdrawals
        ADD COLUMN submission_started boolean NOT NULL DEFAULT true;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE driver_wallet_withdrawals DROP COLUMN submission_started;
    `);
  }
}
