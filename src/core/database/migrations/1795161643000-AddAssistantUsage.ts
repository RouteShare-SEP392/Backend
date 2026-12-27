import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAssistantUsage1795161643000 implements MigrationInterface {
  async up(db: QueryRunner): Promise<void> {
    await db.query(`CREATE TABLE assistant_usage (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      created_at timestamptz NOT NULL DEFAULT now(),
      source varchar(10) NOT NULL CHECK (source IN ('local', 'model', 'unknown')),
      model varchar(200), success boolean NOT NULL,
      input_tokens integer, output_tokens integer, cached_input_tokens integer,
      cost_usd numeric(24,12), latency_ms integer NOT NULL
    )`);
    await db.query('CREATE INDEX assistant_usage_created_at_idx ON assistant_usage(created_at)');
  }

  async down(db: QueryRunner): Promise<void> {
    await db.query('DROP TABLE assistant_usage');
  }
}
