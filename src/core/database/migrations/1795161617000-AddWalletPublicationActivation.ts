import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWalletPublicationActivation1795161617000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      'ALTER TABLE driver_fee_policy ADD COLUMN wallet_effective_at timestamptz',
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      'ALTER TABLE driver_fee_policy DROP COLUMN wallet_effective_at',
    );
  }
}
