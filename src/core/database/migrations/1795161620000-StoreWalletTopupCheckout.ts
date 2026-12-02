import { MigrationInterface, QueryRunner } from 'typeorm';

export class StoreWalletTopupCheckout1795161620000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE driver_wallet_topups ADD COLUMN qr_code text, ADD COLUMN checkout_url text,
        ADD CONSTRAINT wallet_topup_checkout_pair CHECK ((qr_code IS NULL) = (checkout_url IS NULL));
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE driver_wallet_topups DROP CONSTRAINT wallet_topup_checkout_pair,
        DROP COLUMN qr_code, DROP COLUMN checkout_url;
    `);
  }
}
