import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDriverWalletJournal1795161615000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE driver_wallets (
        driver_id uuid PRIMARY KEY REFERENCES users(id),
        available_vnd bigint NOT NULL DEFAULT 0 CHECK (available_vnd >= 0),
        held_vnd bigint NOT NULL DEFAULT 0 CHECK (held_vnd >= 0)
      );

      CREATE TABLE driver_wallet_journal (
        driver_id uuid NOT NULL REFERENCES driver_wallets(driver_id),
        operation_id text NOT NULL CHECK (length(operation_id) > 0),
        available_delta_vnd bigint NOT NULL,
        held_delta_vnd bigint NOT NULL,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        PRIMARY KEY (driver_id, operation_id),
        CHECK (available_delta_vnd <> 0 OR held_delta_vnd <> 0)
      );

      CREATE INDEX driver_wallet_journal_history
        ON driver_wallet_journal (driver_id, created_at DESC, operation_id DESC);
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM driver_wallets) THEN
          RAISE EXCEPTION 'Driver wallets exist';
        END IF;
      END $$;
      DROP TABLE driver_wallet_journal;
      DROP TABLE driver_wallets;
    `);
  }
}
