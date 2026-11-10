import { MigrationInterface, QueryRunner } from "typeorm";

export class AddRecurringTemplateChanges1794268800000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE recurring_trip_template_changes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_id uuid NOT NULL REFERENCES users(id),
      template_id uuid NOT NULL REFERENCES recurring_trip_templates(id),
      client_request_id uuid NOT NULL, fingerprint varchar(64) NOT NULL,
      operation varchar(16) NOT NULL CHECK(operation IN ('SAVE','SCHEDULE')),
      before_values jsonb, after_values jsonb NOT NULL, result jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(owner_id,client_request_id)
    );
    CREATE INDEX recurring_template_change_history ON recurring_trip_template_changes(template_id,created_at DESC,id DESC);
    CREATE INDEX recurring_template_change_created ON recurring_trip_template_changes(created_at DESC,id DESC);`);
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query("DROP TABLE recurring_trip_template_changes");
  }
}
