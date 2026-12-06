import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWalletReconciliationNumbers1795161630000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE driver_wallet_withdrawals
      ADD COLUMN reconciliation_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE driver_wallet_withdrawals DROP COLUMN reconciliation_number');
  }
}
