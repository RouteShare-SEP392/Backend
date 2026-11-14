import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddWeeklyRecurringNotices1794441602000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE recurring_weekly_notice_runs (
        week_start date NOT NULL, kind text NOT NULL, PRIMARY KEY (week_start, kind)
      );
      ALTER TABLE notifications ADD COLUMN recurring_management_id uuid REFERENCES users(id);
      ALTER TABLE notifications DROP CONSTRAINT notifications_subject_check;
      ALTER TABLE notifications ADD CONSTRAINT notifications_subject_check
        CHECK(num_nonnulls(booking_id,trip_id,recurring_template_id,recurring_enrollment_id,recurring_management_id)=1
          AND (recurring_management_id IS NULL OR recurring_management_id=recipient_id));
    `);
  }

  async down(): Promise<void> {
    throw new Error("Weekly recurring notification history must be retained.");
  }
}
