import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWalletNotificationSubject1795161633000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE notifications ADD COLUMN wallet_owner_id uuid REFERENCES driver_wallets(driver_id);
      ALTER TABLE notifications DROP CONSTRAINT notifications_subject_check;
      ALTER TABLE notifications ADD CONSTRAINT notifications_subject_check CHECK (
        num_nonnulls(booking_id, trip_id, recurring_template_id, recurring_enrollment_id,
          recurring_management_id, support_case_id, wallet_owner_id) = 1
        AND (recurring_management_id IS NULL OR recurring_management_id = recipient_id)
        AND (wallet_owner_id IS NULL OR wallet_owner_id = recipient_id)
      );
    `);
  }

  async down(): Promise<void> {
    throw new Error('Wallet notification history must be retained.');
  }
}
