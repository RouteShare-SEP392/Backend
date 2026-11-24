import { MigrationInterface, QueryRunner } from 'typeorm';
import { SUPPORT_TOPICS } from '../../../modules/support/services/post-trip-support-catalog';

export class CreatePostTripSupportCatalog1795161603000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE support_topics (
        key text PRIMARY KEY,
        label text NOT NULL CHECK (length(btrim(label)) > 0),
        sort_order integer NOT NULL,
        enabled boolean NOT NULL DEFAULT true
      )
    `);
    await queryRunner.query(`
      CREATE TABLE support_issues (
        key text PRIMARY KEY,
        topic_key text NOT NULL REFERENCES support_topics(key),
        label text NOT NULL CHECK (length(btrim(label)) > 0),
        prompt text NOT NULL,
        audience text NOT NULL CHECK (audience IN ('BOTH', 'PASSENGER', 'DRIVER')),
        booking_requirement text NOT NULL CHECK (booking_requirement IN ('CONFIRMED_HISTORY', 'BOARD', 'ABSENCE')),
        answer_required boolean NOT NULL,
        trip_wide boolean NOT NULL CHECK (NOT trip_wide OR audience <> 'PASSENGER'),
        priority integer NOT NULL CHECK (priority >= 0),
        sort_order integer NOT NULL,
        enabled boolean NOT NULL DEFAULT true
      )
    `);
    for (const [topicOrder, topic] of SUPPORT_TOPICS.entries()) {
      await queryRunner.query(
        'INSERT INTO support_topics (key, label, sort_order) VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING',
        [topic.key, topic.label, topicOrder],
      );
      for (const [issueOrder, issue] of topic.issues.entries()) {
        await queryRunner.query(
          `INSERT INTO support_issues
           (key, topic_key, label, prompt, audience, booking_requirement, answer_required, trip_wide, priority, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (key) DO NOTHING`,
          [
            issue.key, topic.key, issue.label, issue.prompt, issue.audience,
            issue.bookingRequirement ?? 'CONFIRMED_HISTORY', issue.answerRequired ?? false,
            issue.tripWide ?? false, topic.key === 'safety' ? 1 : 0, issueOrder,
          ],
        );
      }
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE support_issues');
    await queryRunner.query('DROP TABLE support_topics');
  }
}
