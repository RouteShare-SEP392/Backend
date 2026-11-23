import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBookingIncidentReports1794902401000 implements MigrationInterface {
  async up(manager: QueryRunner): Promise<void> {
    await manager.query(`
      CREATE TABLE booking_incident_reports (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        booking_id uuid NOT NULL REFERENCES bookings(id),
        reporter_id uuid NOT NULL REFERENCES users(id),
        client_request_id uuid NOT NULL,
        description text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT booking_incident_report_description CHECK (length(description) BETWEEN 1 AND 2000),
        UNIQUE (reporter_id, client_request_id)
      )
    `);
    await manager.query(`
      CREATE INDEX booking_incident_reports_history_idx
      ON booking_incident_reports (created_at DESC, id DESC)
    `);
  }

  async down(manager: QueryRunner): Promise<void> {
    await manager.query('DROP TABLE booking_incident_reports');
  }
}
