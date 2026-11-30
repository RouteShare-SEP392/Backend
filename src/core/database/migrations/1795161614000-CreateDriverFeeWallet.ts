import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDriverFeeWallet1795161614000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE driver_fee_policy (
        singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
        publish_mode smallint NOT NULL DEFAULT 0 CHECK (publish_mode IN (0, 1)),
        effective_at timestamptz
      );
      INSERT INTO driver_fee_policy DEFAULT VALUES;

      CREATE TABLE driver_fee_ledger (
        id uuid PRIMARY KEY,
        driver_id uuid NOT NULL REFERENCES users(id),
        kind text NOT NULL,
        amount numeric(14,2) NOT NULL,
        booking_id uuid UNIQUE REFERENCES bookings(id),
        bank_reference text UNIQUE,
        actor_id uuid NOT NULL REFERENCES users(id),
        note text,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        CHECK (
          (kind = 'BOOKING_FEE' AND amount < 0 AND booking_id IS NOT NULL AND bank_reference IS NULL)
          OR (kind = 'TOP_UP' AND amount > 0 AND booking_id IS NULL AND bank_reference IS NOT NULL)
          OR (kind = 'ADJUSTMENT' AND amount <> 0 AND booking_id IS NULL AND bank_reference IS NULL AND note IS NOT NULL)
        )
      );
      CREATE INDEX driver_fee_ledger_driver_time ON driver_fee_ledger(driver_id, created_at DESC, id DESC);
      CREATE TABLE driver_fee_topups (
        id uuid PRIMARY KEY,
        driver_id uuid NOT NULL REFERENCES users(id),
        amount numeric(14,2) NOT NULL CHECK (amount > 0),
        bank_name text NOT NULL,
        account_number text NOT NULL,
        account_holder text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        confirmed_at timestamptz,
        UNIQUE (id, driver_id)
      );
      CREATE UNIQUE INDEX driver_fee_one_pending_topup ON driver_fee_topups(driver_id) WHERE confirmed_at IS NULL;
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    // Never silently discard recorded money on a rollback.
    await runner.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM driver_fee_ledger) THEN
        RAISE EXCEPTION 'Driver fee ledger is not empty';
      END IF;
    END $$;
    DROP TABLE driver_fee_topups;
    DROP TABLE driver_fee_ledger;
    DROP TABLE driver_fee_policy;`);
  }
}
