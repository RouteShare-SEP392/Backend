import { MigrationInterface, QueryRunner } from 'typeorm';

export class LeaseWalletOutbox1795161618000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE driver_wallet_outbox
        ADD COLUMN lease_token uuid,
        ADD COLUMN lease_until timestamptz,
        ADD CONSTRAINT driver_wallet_outbox_lease_pair
          CHECK ((lease_token IS NULL) = (lease_until IS NULL));
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE driver_wallet_outbox
        DROP CONSTRAINT driver_wallet_outbox_lease_pair,
        DROP COLUMN lease_token,
        DROP COLUMN lease_until;
    `);
  }
}
