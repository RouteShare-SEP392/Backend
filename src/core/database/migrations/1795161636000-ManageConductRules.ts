import { MigrationInterface, QueryRunner } from 'typeorm';
import { CONDUCT_TOPICS } from '../../../modules/conduct/conduct-policy';

export class ManageConductRules1795161636000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE conduct_rules (
      code text PRIMARY KEY, topic_id text NOT NULL, role text NOT NULL CHECK(role IN ('BOTH','PASSENGER','DRIVER')),
      title text NOT NULL, guidance text NOT NULL, points integer NOT NULL CHECK(points BETWEEN 1 AND 4),
      active boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1, ordinal bigserial UNIQUE);
      CREATE TABLE conduct_rule_changes (
        code text REFERENCES conduct_rules(code), version integer NOT NULL, admin_id uuid NOT NULL REFERENCES users(id),
        reason text NOT NULL, snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        PRIMARY KEY(code,version));
      ALTER TABLE conduct_decisions ADD COLUMN rule_version integer;`);
    for (const topic of CONDUCT_TOPICS) for (const r of topic.rules) {
      await db.query('INSERT INTO conduct_rules(code,topic_id,role,title,guidance,points) VALUES($1,$2,$3,$4,$5,$6)',
        [r.code,topic.id,r.role,r.title,r.guidance,r.points]);
    }
  }
  async down(db: QueryRunner) {
    await db.query('ALTER TABLE conduct_decisions DROP COLUMN rule_version; DROP TABLE conduct_rule_changes, conduct_rules');
  }
}
