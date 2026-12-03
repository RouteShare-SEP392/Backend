import { MigrationInterface, QueryRunner } from 'typeorm';

export class LinkWalletFeeEntries1795161629000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE driver_wallet_journal
        ADD COLUMN booking_id uuid REFERENCES bookings(id),
        ADD COLUMN topup_id uuid REFERENCES driver_wallet_topups(id),
        ADD CONSTRAINT wallet_journal_fee_reference CHECK (
          booking_id IS NULL AND topup_id IS NULL OR
          booking_id IS NOT NULL AND available_delta_vnd < 0 AND held_delta_vnd = 0
        );

      UPDATE driver_wallet_journal j
      SET booking_id = b.id
      FROM bookings b
      JOIN trips trip ON trip.id = b.trip_id
      WHERE j.driver_id = trip.driver_id
        AND j.operation_id = 'booking-fee:' || b.id::text
        AND j.available_delta_vnd < 0 AND j.held_delta_vnd = 0;

      UPDATE driver_wallet_journal j
      SET booking_id = b.id, topup_id = t.id
      FROM bookings b, trips trip, driver_wallet_topups t
      WHERE trip.id = b.trip_id AND j.driver_id = trip.driver_id
        AND t.driver_id = j.driver_id
        AND split_part(j.operation_id, ':', 2) = t.id::text
        AND split_part(j.operation_id, ':', 3) = b.id::text
        AND j.operation_id = 'topup-fee:' || t.id::text || ':' || b.id::text
        AND j.available_delta_vnd < 0 AND j.held_delta_vnd = 0;

      CREATE INDEX wallet_journal_booking_fee ON driver_wallet_journal (booking_id, driver_id)
        WHERE booking_id IS NOT NULL;
      CREATE INDEX wallet_journal_topup_fee ON driver_wallet_journal (topup_id, driver_id)
        WHERE topup_id IS NOT NULL;
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE driver_wallet_journal DROP CONSTRAINT wallet_journal_fee_reference,
        DROP COLUMN topup_id, DROP COLUMN booking_id;
    `);
  }
}
