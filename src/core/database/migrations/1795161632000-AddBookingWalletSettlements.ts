import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBookingWalletSettlements1795161632000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE booking_wallet_holds ADD COLUMN settled_at timestamptz,
        ADD CONSTRAINT booking_wallet_hold_terminal CHECK (released_at IS NULL OR settled_at IS NULL);
      CREATE TABLE booking_wallet_settlements (
        booking_id uuid PRIMARY KEY REFERENCES booking_wallet_holds(booking_id),
        driver_id uuid NOT NULL REFERENCES driver_wallets(driver_id),
        collected_vnd bigint NOT NULL CHECK (collected_vnd > 0),
        driver_credit_vnd bigint NOT NULL CHECK (driver_credit_vnd >= 0),
        platform_credit_vnd bigint NOT NULL CHECK (platform_credit_vnd >= 0),
        released_vnd bigint NOT NULL CHECK (released_vnd >= 0),
        created_at timestamptz NOT NULL,
        CHECK (collected_vnd = driver_credit_vnd + platform_credit_vnd)
      );
      ALTER TABLE bookings DROP CONSTRAINT bookings_receipt_method_check;
      ALTER TABLE bookings ADD CONSTRAINT bookings_receipt_method_check
        CHECK (receipt_method IN ('CASH','BANK_TRANSFER','WALLET'));
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM booking_wallet_settlements) THEN
          RAISE EXCEPTION 'Booking wallet settlement history exists';
        END IF;
      END $$;
      ALTER TABLE bookings DROP CONSTRAINT bookings_receipt_method_check;
      ALTER TABLE bookings ADD CONSTRAINT bookings_receipt_method_check
        CHECK (receipt_method IN ('CASH','BANK_TRANSFER'));
      DROP TABLE booking_wallet_settlements;
      ALTER TABLE booking_wallet_holds DROP CONSTRAINT booking_wallet_hold_terminal, DROP COLUMN settled_at;
    `);
  }
}
