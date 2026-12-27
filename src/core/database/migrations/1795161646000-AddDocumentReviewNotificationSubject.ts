import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDocumentReviewNotificationSubject1795161646000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE notifications ADD COLUMN driver_profile_id uuid REFERENCES driver_profiles(id);
      ALTER TABLE notifications DROP CONSTRAINT notifications_subject_check;
      ALTER TABLE notifications ADD CONSTRAINT notifications_subject_check CHECK (
        num_nonnulls(booking_id, trip_id, recurring_template_id, recurring_enrollment_id,
          recurring_management_id, support_case_id, wallet_owner_id, account_lock_id, driver_profile_id) = 1
        AND (recurring_management_id IS NULL OR recurring_management_id = recipient_id)
        AND (wallet_owner_id IS NULL OR wallet_owner_id = recipient_id)
      );
    `);
  }

  async down(): Promise<void> {
    throw new Error('Document review notification history must be retained.');
  }
}
