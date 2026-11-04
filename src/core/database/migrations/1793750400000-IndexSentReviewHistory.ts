import { MigrationInterface, QueryRunner } from "typeorm";

export class IndexSentReviewHistory1793750400000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      "CREATE INDEX IF NOT EXISTS review_sent_timeline ON reviews(reviewer_id, created_at DESC, id DESC)",
    );
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query("DROP INDEX IF EXISTS review_sent_timeline");
  }
}
