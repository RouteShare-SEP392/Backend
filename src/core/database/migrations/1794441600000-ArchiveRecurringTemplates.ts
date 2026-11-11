import { MigrationInterface, QueryRunner } from "typeorm";

export class ArchiveRecurringTemplates1794441600000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE recurring_trip_templates ADD COLUMN archived_at timestamptz;
      ALTER TABLE recurring_trip_template_changes DROP CONSTRAINT recurring_trip_template_changes_operation_check;
      ALTER TABLE recurring_trip_template_changes ADD CONSTRAINT recurring_trip_template_changes_operation_check
        CHECK(operation IN ('SAVE','SCHEDULE','AUTOMATION','ARCHIVE'));`);
  }

  async down(runner: QueryRunner): Promise<void> {
    const [row] = await runner.query("SELECT EXISTS(SELECT 1 FROM recurring_trip_templates WHERE archived_at IS NOT NULL) AS used");
    if (row.used) throw new Error("Recurring template archive history must be retained.");
    await runner.query(`ALTER TABLE recurring_trip_templates DROP COLUMN archived_at;
      ALTER TABLE recurring_trip_template_changes DROP CONSTRAINT recurring_trip_template_changes_operation_check;
      ALTER TABLE recurring_trip_template_changes ADD CONSTRAINT recurring_trip_template_changes_operation_check
        CHECK(operation IN ('SAVE','SCHEDULE','AUTOMATION'));`);
  }
}
