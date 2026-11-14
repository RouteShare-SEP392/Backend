import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRecurringPendingWeekdays1794800000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE recurring_trip_enrollments ADD COLUMN pending_weekdays smallint[]');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE recurring_trip_enrollments DROP COLUMN pending_weekdays');
  }
}
