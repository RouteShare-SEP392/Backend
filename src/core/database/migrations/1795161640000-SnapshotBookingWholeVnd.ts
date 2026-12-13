import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SnapshotBookingWholeVnd1795161640000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE bookings ADD COLUMN round_payable_to_units boolean NOT NULL DEFAULT false');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE bookings DROP COLUMN round_payable_to_units');
  }
}

