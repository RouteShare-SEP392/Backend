import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBookingMeetingLabels1795161638000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE bookings ADD COLUMN pickup_meeting_label text, ADD COLUMN dropoff_meeting_label text');
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE bookings DROP COLUMN pickup_meeting_label, DROP COLUMN dropoff_meeting_label');
  }
}
