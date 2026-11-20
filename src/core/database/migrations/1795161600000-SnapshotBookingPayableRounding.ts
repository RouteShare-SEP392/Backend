import { MigrationInterface, QueryRunner } from 'typeorm';

export class SnapshotBookingPayableRounding1795161600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE bookings ADD COLUMN round_payable_to_hundreds boolean NOT NULL DEFAULT false',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE bookings DROP COLUMN round_payable_to_hundreds');
  }
}
