import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddNotificationExpiry1794441601000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE recurring_publication_reminder_expiries (
      notification_id uuid PRIMARY KEY REFERENCES notifications(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL
    )`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query("DROP TABLE recurring_publication_reminder_expiries");
  }
}
