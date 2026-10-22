import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBookingRejectionDetails1792886400000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`ALTER TABLE bookings ADD COLUMN rejection_reason_code varchar(32),
      ADD COLUMN driver_rejection_explanation varchar(200)`);
    await r.query(`ALTER TABLE bookings ADD CONSTRAINT bookings_rejection_reason_code_check
      CHECK (rejection_reason_code IS NULL OR rejection_reason_code IN ('DRIVER_DECLINED','SEATS_UNAVAILABLE'))`);
  }

  async down(r: QueryRunner): Promise<void> {
    await r.query('ALTER TABLE bookings DROP CONSTRAINT bookings_rejection_reason_code_check');
    await r.query('ALTER TABLE bookings DROP COLUMN driver_rejection_explanation, DROP COLUMN rejection_reason_code');
  }
}
