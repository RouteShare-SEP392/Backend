import { MigrationInterface, QueryRunner } from "typeorm";

export class AllowSupportCaseRequeueEvent1795161608000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE support_case_events DROP CONSTRAINT support_case_events_kind_check;
      ALTER TABLE support_case_events ADD CONSTRAINT support_case_events_kind_check
        CHECK (kind IN ('CLAIMED','REASSIGNED','RECLASSIFIED','LINKED','RESOLVED','REOPENED','REQUEUED'));
    `);
  }

  async down(): Promise<void> {
    throw new Error("Support case handling history must be retained.");
  }
}
