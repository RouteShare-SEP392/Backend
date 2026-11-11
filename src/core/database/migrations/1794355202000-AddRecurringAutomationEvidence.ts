import { MigrationInterface, QueryRunner } from 'typeorm';
export class AddRecurringAutomationEvidence1794355202000 implements MigrationInterface {
  async up(r:QueryRunner):Promise<void> {
    await r.query(`ALTER TABLE recurring_trip_template_changes DROP CONSTRAINT recurring_trip_template_changes_operation_check;
      ALTER TABLE recurring_trip_template_changes ADD CONSTRAINT recurring_trip_template_changes_operation_check CHECK(operation IN ('SAVE','SCHEDULE','AUTOMATION'));`);
    await r.query(`ALTER TABLE recurring_trip_occurrences ADD COLUMN published_at timestamptz;
      UPDATE recurring_trip_occurrences o SET published_at=t.created_at FROM trips t WHERE t.id=o.current_trip_id;
      ALTER TABLE recurring_trip_occurrences ALTER COLUMN published_at SET DEFAULT clock_timestamp(),ALTER COLUMN published_at SET NOT NULL;`);
  }
  async down(r:QueryRunner):Promise<void> {
    const [row]=await r.query("SELECT EXISTS(SELECT 1 FROM recurring_trip_template_changes WHERE operation='AUTOMATION') AS used");
    if(row.used) throw new Error('Recurring automation evidence must be retained.');
    await r.query('ALTER TABLE recurring_trip_occurrences DROP COLUMN published_at');
    await r.query(`ALTER TABLE recurring_trip_template_changes DROP CONSTRAINT recurring_trip_template_changes_operation_check;
      ALTER TABLE recurring_trip_template_changes ADD CONSTRAINT recurring_trip_template_changes_operation_check CHECK(operation IN ('SAVE','SCHEDULE'));`);
  }
}
