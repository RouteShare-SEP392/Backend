import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSupportNotificationSubject1795161605000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE support_cases ADD CONSTRAINT support_cases_id_reporter_unique UNIQUE (id, reporter_id);
      ALTER TABLE notifications ADD COLUMN support_case_id uuid;
      ALTER TABLE notifications ADD CONSTRAINT notifications_support_case_owner_fk
        FOREIGN KEY (support_case_id, recipient_id) REFERENCES support_cases(id, reporter_id);
      ALTER TABLE notifications DROP CONSTRAINT notifications_subject_check;
      ALTER TABLE notifications ADD CONSTRAINT notifications_subject_check
        CHECK (num_nonnulls(booking_id, trip_id, recurring_template_id, recurring_enrollment_id, recurring_management_id, support_case_id) = 1
          AND (recurring_management_id IS NULL OR recurring_management_id = recipient_id));
    `);
  }

  async down(): Promise<void> {
    throw new Error('Support notification history must be retained.');
  }
}
