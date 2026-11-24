import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSupportCaseRequestAliases1795161606000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE support_case_request_aliases (
        reporter_id uuid NOT NULL,
        client_request_id uuid NOT NULL,
        case_id uuid NOT NULL,
        answer text NOT NULL CHECK (length(answer) <= 2000),
        PRIMARY KEY (reporter_id, client_request_id),
        FOREIGN KEY (case_id, reporter_id) REFERENCES support_cases(id, reporter_id)
      )
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE support_case_request_aliases');
  }
}
