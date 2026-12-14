import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedBookingPickupSurcharge1795161641000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'INSERT INTO system_settings (setting_key, setting_value) VALUES ($1, $2) ON CONFLICT (setting_key) DO NOTHING',
      ['booking_pickup_surcharge_vnd', '2000'],
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DELETE FROM system_settings WHERE setting_key = $1',
      ['booking_pickup_surcharge_vnd'],
    );
  }
}
