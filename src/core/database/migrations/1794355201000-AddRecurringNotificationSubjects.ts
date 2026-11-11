import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRecurringNotificationSubjects1794355201000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`
      ALTER TABLE notifications
        ADD COLUMN recurring_template_id uuid REFERENCES recurring_trip_templates(id),
        ADD COLUMN recurring_enrollment_id uuid REFERENCES recurring_trip_enrollments(id);
      ALTER TABLE notifications DROP CONSTRAINT notifications_subject_check;
      ALTER TABLE notifications ADD CONSTRAINT notifications_subject_check
        CHECK(num_nonnulls(booking_id,trip_id,recurring_template_id,recurring_enrollment_id)=1);
      CREATE INDEX notification_recurring_template ON notifications(recurring_template_id) WHERE recurring_template_id IS NOT NULL;
      CREATE INDEX notification_recurring_enrollment ON notifications(recurring_enrollment_id) WHERE recurring_enrollment_id IS NOT NULL;
    `);
  }

  async down(r: QueryRunner): Promise<void> {
    const [row] = await r.query(`SELECT EXISTS(SELECT 1 FROM notifications
      WHERE recurring_template_id IS NOT NULL OR recurring_enrollment_id IS NOT NULL) AS retained`);
    if (row.retained) throw new Error('Còn thông báo định kỳ; không thể hoàn tác mà mất lịch sử.');
    await r.query(`ALTER TABLE notifications DROP CONSTRAINT notifications_subject_check;
      ALTER TABLE notifications DROP COLUMN recurring_template_id,DROP COLUMN recurring_enrollment_id;
      ALTER TABLE notifications ADD CONSTRAINT notifications_subject_check CHECK(num_nonnulls(booking_id,trip_id)=1);`);
  }
}
