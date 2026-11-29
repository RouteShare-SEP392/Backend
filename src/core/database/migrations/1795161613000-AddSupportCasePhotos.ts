import { MigrationInterface, QueryRunner } from "typeorm";

export class AddSupportCasePhotos1795161613000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE support_cases
        ADD COLUMN photo_keys text[] NOT NULL DEFAULT '{}'
        CHECK (cardinality(photo_keys) <= 3)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE support_cases DROP COLUMN photo_keys");
  }
}
