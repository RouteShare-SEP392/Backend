import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePostTripSupportCases1795161604000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE support_cases (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        reporter_id uuid NOT NULL REFERENCES users(id),
        client_request_id uuid NOT NULL,
        booking_id uuid REFERENCES bookings(id),
        trip_id uuid REFERENCES trips(id),
        original_issue_key text NOT NULL REFERENCES support_issues(key),
        handling_issue_key text NOT NULL REFERENCES support_issues(key),
        issue_label text NOT NULL,
        prompt text NOT NULL,
        answer text NOT NULL CHECK (length(answer) <= 2000),
        priority integer NOT NULL CHECK (priority >= 0),
        status text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'ASSIGNED', 'RESOLVED')),
        assigned_admin_id uuid REFERENCES users(id),
        queued_at timestamptz NOT NULL DEFAULT statement_timestamp(),
        created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
        UNIQUE (reporter_id, client_request_id),
        CHECK (num_nonnulls(booking_id, trip_id) = 1),
        CHECK ((status = 'QUEUED') = (assigned_admin_id IS NULL))
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX support_cases_open_booking
      ON support_cases (reporter_id, booking_id, original_issue_key)
      WHERE booking_id IS NOT NULL AND status <> 'RESOLVED'
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX support_cases_open_trip
      ON support_cases (reporter_id, trip_id, original_issue_key)
      WHERE trip_id IS NOT NULL AND status <> 'RESOLVED'
    `);
    await queryRunner.query(`
      CREATE INDEX support_cases_queue ON support_cases (priority DESC, queued_at, id)
      WHERE status <> 'RESOLVED'
    `);
    await queryRunner.query(`
      CREATE INDEX support_cases_reporter ON support_cases (reporter_id, created_at DESC, id DESC)
    `);
    await queryRunner.query(`
      CREATE TABLE support_case_events (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        case_id uuid NOT NULL REFERENCES support_cases(id),
        actor_id uuid NOT NULL REFERENCES users(id),
        kind text NOT NULL CHECK (kind IN ('CLAIMED', 'REASSIGNED', 'RECLASSIFIED', 'LINKED', 'RESOLVED', 'REOPENED')),
        response text,
        internal_note text,
        related_case_id uuid REFERENCES support_cases(id),
        created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
        CHECK (kind <> 'RESOLVED' OR (response IS NOT NULL AND length(btrim(response)) > 0)),
        CHECK (related_case_id IS NULL OR related_case_id <> case_id)
      )
    `);
    await queryRunner.query('CREATE INDEX support_case_events_history ON support_case_events (case_id, id)');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE support_case_events');
    await queryRunner.query('DROP TABLE support_cases');
  }
}
