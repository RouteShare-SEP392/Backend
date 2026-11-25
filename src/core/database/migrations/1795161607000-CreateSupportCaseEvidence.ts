import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSupportCaseEvidence1795161607000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE support_case_evidence (
        case_id uuid NOT NULL REFERENCES support_cases(id),
        message_id uuid NOT NULL,
        body text,
        sender_id uuid NOT NULL REFERENCES users(id),
        sent_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL,
        PRIMARY KEY (case_id, message_id)
      );
      CREATE INDEX support_case_evidence_expiry ON support_case_evidence (expires_at);
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE support_case_evidence');
  }
}
