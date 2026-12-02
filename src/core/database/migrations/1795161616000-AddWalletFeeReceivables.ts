import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWalletFeeReceivables1795161616000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE trips ADD COLUMN wallet_fee_collection_enabled boolean NOT NULL DEFAULT false;
      CREATE TABLE driver_wallet_fee_receivables (
        booking_id uuid PRIMARY KEY REFERENCES bookings(id),
        driver_id uuid NOT NULL REFERENCES driver_wallets(driver_id),
        original_fee_vnd numeric(14,2) NOT NULL CHECK (original_fee_vnd > 0),
        due_vnd bigint NOT NULL CHECK (due_vnd > 0 AND due_vnd % 100 = 0),
        collected_vnd bigint NOT NULL CHECK (collected_vnd BETWEEN 0 AND due_vnd),
        created_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
      CREATE INDEX driver_wallet_fee_outstanding
        ON driver_wallet_fee_receivables (driver_id, created_at, booking_id)
        WHERE collected_vnd < due_vnd;
      CREATE TABLE driver_wallet_outbox (
        event_id text PRIMARY KEY,
        event_type text NOT NULL,
        payload jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        published_at timestamptz
      );
      CREATE INDEX driver_wallet_outbox_unpublished
        ON driver_wallet_outbox (created_at, event_id) WHERE published_at IS NULL;
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM driver_wallet_fee_receivables)
          OR EXISTS (SELECT 1 FROM driver_wallet_outbox)
          OR EXISTS (SELECT 1 FROM trips WHERE wallet_fee_collection_enabled) THEN
          RAISE EXCEPTION 'Wallet fee records exist';
        END IF;
      END $$;
      DROP TABLE driver_wallet_outbox;
      DROP TABLE driver_wallet_fee_receivables;
      ALTER TABLE trips DROP COLUMN wallet_fee_collection_enabled;
    `);
  }
}
