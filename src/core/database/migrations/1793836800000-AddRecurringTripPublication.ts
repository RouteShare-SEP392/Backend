import { MigrationInterface, QueryRunner } from "typeorm";
export class AddRecurringTripPublication1793836800000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE recurring_trip_templates (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users(id),
        version integer NOT NULL DEFAULT 1 CHECK(version>0), weekdays smallint[] NOT NULL,
        local_time varchar(5) NOT NULL, prepared jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK(cardinality(weekdays) BETWEEN 1 AND 7),
        CHECK(weekdays <@ ARRAY[0,1,2,3,4,5,6]::smallint[])
      );
      CREATE INDEX recurring_template_owner ON recurring_trip_templates(owner_id,updated_at DESC);
      CREATE TABLE recurring_trip_batches (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users(id),
        template_id uuid NOT NULL REFERENCES recurring_trip_templates(id), template_version integer NOT NULL,
        client_request_id uuid NOT NULL, fingerprint varchar(64) NOT NULL, window_start date NOT NULL,
        state varchar(16) NOT NULL CHECK(state IN ('PUBLISHED','BLOCKED')),
        outcomes jsonb NOT NULL, trip_ids jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(owner_id,client_request_id)
      );
      CREATE TABLE recurring_trip_attempts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id uuid NOT NULL REFERENCES users(id),
        template_id uuid NOT NULL REFERENCES recurring_trip_templates(id),batch_id uuid REFERENCES recurring_trip_batches(id),
        created_at timestamptz NOT NULL DEFAULT now(),state varchar(16) NOT NULL CHECK(state IN ('PUBLISHED','BLOCKED','FAILED')),
        outcomes jsonb NOT NULL,trip_ids jsonb NOT NULL
      );
      CREATE INDEX recurring_attempt_history ON recurring_trip_attempts(created_at DESC,id DESC);
      CREATE INDEX recurring_batch_template ON recurring_trip_batches(template_id,created_at DESC);
      CREATE TABLE recurring_trip_occurrences (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), template_id uuid NOT NULL REFERENCES recurring_trip_templates(id),
        local_date date NOT NULL, batch_id uuid NOT NULL REFERENCES recurring_trip_batches(id),
        current_trip_id uuid NOT NULL REFERENCES trips(id), UNIQUE(template_id,local_date)
      );
      CREATE INDEX recurring_occurrence_trip ON recurring_trip_occurrences(current_trip_id);
    `);
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      "DROP TABLE recurring_trip_attempts; DROP TABLE recurring_trip_occurrences; DROP TABLE recurring_trip_batches; DROP TABLE recurring_trip_templates",
    );
  }
}
