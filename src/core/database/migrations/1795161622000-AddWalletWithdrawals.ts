import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWalletWithdrawals1795161622000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE driver_wallet_withdrawals (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        driver_id uuid NOT NULL REFERENCES driver_wallets(driver_id),
        client_request_id uuid NOT NULL,
        bank_account_id uuid NOT NULL REFERENCES driver_wallet_bank_accounts(id),
        bank_bin text NOT NULL,
        account_number text NOT NULL,
        account_holder text NOT NULL,
        amount_vnd bigint NOT NULL CHECK (amount_vnd > 0),
        status text NOT NULL DEFAULT 'QUEUED'
          CHECK (status IN ('QUEUED', 'PROCESSING', 'SUCCEEDED', 'FAILED')),
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        UNIQUE (driver_id, client_request_id)
      );
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM driver_wallet_withdrawals) THEN
          RAISE EXCEPTION 'Wallet withdrawals exist';
        END IF;
      END $$;
      DROP TABLE driver_wallet_withdrawals;
    `);
  }
}
