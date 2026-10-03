import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserPushTokensTable1727300000000 implements MigrationInterface {
  name = 'CreateUserPushTokensTable1727300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_push_tokens" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "token" text NOT NULL,
        "device_type" character varying(50),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_push_tokens_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_user_push_tokens_token" UNIQUE ("token"),
        CONSTRAINT "FK_user_push_tokens_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS "IDX_user_push_tokens_user_id" ON "user_push_tokens" ("user_id");
      CREATE INDEX IF NOT EXISTS "IDX_user_push_tokens_token" ON "user_push_tokens" ("token");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS "user_push_tokens";
    `);
  }
}
