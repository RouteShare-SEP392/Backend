import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBookingWalletHolds1795161631000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE booking_wallet_holds (
        booking_id uuid PRIMARY KEY REFERENCES bookings(id),
        owner_id uuid NOT NULL REFERENCES driver_wallets(driver_id) DEFERRABLE INITIALLY DEFERRED,
        amount_vnd bigint NOT NULL CHECK (amount_vnd >= 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        released_at timestamptz
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM booking_wallet_holds) THEN
          RAISE EXCEPTION 'Booking wallet hold history exists';
        END IF;
      END $$;
      DROP TABLE booking_wallet_holds;
    `);
  }
}
