import { MigrationInterface, QueryRunner } from 'typeorm';

export class HandleConversationReports1795161637000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`ALTER TABLE booking_incident_reports
      ADD COLUMN assigned_admin_id uuid REFERENCES users(id),
      ADD COLUMN claimed_at timestamptz,
      ADD COLUMN resolved_at timestamptz,
      ADD COLUMN response text,
      ADD COLUMN internal_note text,
      ADD CONSTRAINT incident_handling_state CHECK (
        (assigned_admin_id IS NULL) = (claimed_at IS NULL)
        AND (resolved_at IS NULL) = (response IS NULL)
        AND (resolved_at IS NULL OR claimed_at IS NOT NULL)
        AND (internal_note IS NULL OR resolved_at IS NOT NULL))`);
  }
  async down(db: QueryRunner) {
    await db.query(`ALTER TABLE booking_incident_reports DROP CONSTRAINT incident_handling_state,
      DROP COLUMN assigned_admin_id, DROP COLUMN claimed_at, DROP COLUMN resolved_at,
      DROP COLUMN response, DROP COLUMN internal_note`);
  }
}
