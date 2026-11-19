import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEnrollmentChatSubject1794902403000 implements MigrationInterface {
  async up(manager: QueryRunner): Promise<void> {
    await manager.query(`
      ALTER TABLE booking_chat_conversations
        ALTER COLUMN booking_id DROP NOT NULL,
        ADD COLUMN enrollment_id uuid UNIQUE REFERENCES recurring_trip_enrollments(id) ON DELETE CASCADE,
        ADD CONSTRAINT booking_chat_conversation_subject CHECK (
          num_nonnulls(booking_id, enrollment_id) = 1
        )
    `);
    await manager.query(`
      INSERT INTO booking_chat_conversations (enrollment_id, created_at, send_cutoff_at)
      SELECT id, approved_at, stopped_at
      FROM recurring_trip_enrollments
      WHERE approved_at IS NOT NULL
        AND (stopped_at IS NULL OR stopped_at > statement_timestamp() - interval '24 hours')
      ON CONFLICT (enrollment_id) DO NOTHING
    `);
    await manager.query(`
      ALTER TABLE booking_incident_reports
        ALTER COLUMN booking_id DROP NOT NULL,
        ADD COLUMN enrollment_id uuid REFERENCES recurring_trip_enrollments(id),
        ADD CONSTRAINT booking_incident_report_subject CHECK (
          num_nonnulls(booking_id, enrollment_id) = 1
        )
    `);
  }

  async down(manager: QueryRunner): Promise<void> {
    await manager.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM booking_chat_conversations WHERE enrollment_id IS NOT NULL)
          OR EXISTS (SELECT 1 FROM booking_incident_reports WHERE enrollment_id IS NOT NULL) THEN
          RAISE EXCEPTION 'Enrollment chat conversations must be preserved before rollback';
        END IF;
      END $$;
      ALTER TABLE booking_incident_reports
        DROP CONSTRAINT booking_incident_report_subject,
        DROP COLUMN enrollment_id,
        ALTER COLUMN booking_id SET NOT NULL;
            ALTER TABLE booking_chat_conversations
        DROP CONSTRAINT booking_chat_conversation_subject,
        DROP COLUMN enrollment_id,
        ALTER COLUMN booking_id SET NOT NULL
    `);
  }
}
