import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SnapshotBookingPickupSurcharge1795161642000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE bookings ADD COLUMN pickup_surcharge_vnd integer NOT NULL DEFAULT 0 CHECK (pickup_surcharge_vnd >= 0)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE bookings DROP COLUMN pickup_surcharge_vnd');
  }
}
