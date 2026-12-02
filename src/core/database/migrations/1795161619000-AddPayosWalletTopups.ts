import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPayosWalletTopups1795161619000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE driver_wallet_topups (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        driver_id uuid NOT NULL REFERENCES driver_wallets(driver_id),
        client_request_id uuid NOT NULL,
        order_code bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
        amount_vnd bigint NOT NULL CHECK (amount_vnd > 0),
        payment_link_id text UNIQUE,
        account_number text,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        credited_at timestamptz,
        UNIQUE (driver_id, client_request_id),
        CHECK ((payment_link_id IS NULL) = (account_number IS NULL)),
        CHECK (credited_at IS NULL OR payment_link_id IS NOT NULL)
      );
      CREATE TABLE driver_wallet_topup_transfers (
        provider_reference text PRIMARY KEY,
        topup_id uuid NOT NULL REFERENCES driver_wallet_topups(id),
        amount_vnd bigint NOT NULL CHECK (amount_vnd > 0),
        status text NOT NULL CHECK (status IN ('CREDITED', 'RECONCILIATION')),
        recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
      CREATE UNIQUE INDEX driver_wallet_topup_credit_once
        ON driver_wallet_topup_transfers (topup_id) WHERE status = 'CREDITED';
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM driver_wallet_topups) THEN
          RAISE EXCEPTION 'Wallet top-up records exist';
        END IF;
      END $$;
      DROP TABLE driver_wallet_topup_transfers;
      DROP TABLE driver_wallet_topups;
    `);
  }
}
