import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWalletBankAccounts1795161621000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE driver_wallet_bank_accounts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        driver_id uuid NOT NULL REFERENCES driver_wallets(driver_id),
        bank_bin text NOT NULL CHECK (bank_bin ~ '^[0-9]{6}$'),
        account_number text NOT NULL CHECK (account_number ~ '^[0-9]{5,32}$'),
        account_holder text NOT NULL CHECK (length(account_holder) BETWEEN 2 AND 150),
        status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
        reviewed_by uuid REFERENCES users(id),
        reviewed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        CHECK ((status = 'PENDING' AND reviewed_by IS NULL AND reviewed_at IS NULL)
          OR (status <> 'PENDING' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
      );
      CREATE UNIQUE INDEX driver_wallet_bank_account_active
        ON driver_wallet_bank_accounts (driver_id, bank_bin, account_number)
        WHERE status IN ('PENDING', 'APPROVED');
      CREATE INDEX driver_wallet_bank_account_history
        ON driver_wallet_bank_accounts (driver_id, created_at DESC, id DESC);
      CREATE INDEX driver_wallet_bank_account_pending
        ON driver_wallet_bank_accounts (created_at, id) WHERE status = 'PENDING';
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM driver_wallet_bank_accounts) THEN
          RAISE EXCEPTION 'Wallet bank accounts exist';
        END IF;
      END $$;
      DROP TABLE driver_wallet_bank_accounts;
    `);
  }
}
