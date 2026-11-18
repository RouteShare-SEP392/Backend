import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBookingIncidentEvidence1794902402000 implements MigrationInterface {
  async up(manager: QueryRunner): Promise<void> {
    await manager.query(`
      CREATE TABLE booking_incident_evidence (
        report_id uuid NOT NULL REFERENCES booking_incident_reports(id) ON DELETE CASCADE,
        message_id uuid NOT NULL,
        position bigint NOT NULL,
        sender_id uuid NOT NULL,
        body text NOT NULL,
        sent_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL,
        PRIMARY KEY (report_id, message_id)
      )
    `);
    await manager.query(`
      CREATE INDEX booking_incident_evidence_expiry_idx
      ON booking_incident_evidence (expires_at, report_id, message_id)
    `);
  }

  async down(manager: QueryRunner): Promise<void> {
    await manager.query('DROP TABLE booking_incident_evidence');
  }
}
