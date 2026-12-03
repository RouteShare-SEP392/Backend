import { MigrationInterface, QueryRunner } from 'typeorm';

export class LinkConductDecisionToSupportCase1795161629000 implements MigrationInterface {
  async up(db: QueryRunner): Promise<void> {
    await db.query(`ALTER TABLE conduct_decisions ADD COLUMN support_case_id uuid REFERENCES support_cases(id);
      CREATE UNIQUE INDEX conduct_one_decision_per_case ON conduct_decisions(support_case_id) WHERE support_case_id IS NOT NULL`);
  }

  async down(db: QueryRunner): Promise<void> {
    await db.query('ALTER TABLE conduct_decisions DROP COLUMN support_case_id');
  }
}
