import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBookingEstimateBreakdown1795161635000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE bookings ADD COLUMN estimated_fare_details jsonb');
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE bookings DROP COLUMN estimated_fare_details');
  }
}
