import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateReviewsTable1791936000000 implements MigrationInterface {
  name = 'CreateReviewsTable1791936000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "review_role_enum" AS ENUM ('PASSENGER_TO_DRIVER', 'DRIVER_TO_PASSENGER');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;

      CREATE TABLE IF NOT EXISTS "reviews" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "trip_id" uuid NOT NULL,
        "booking_id" uuid NOT NULL,
        "reviewer_id" uuid NOT NULL,
        "reviewee_id" uuid NOT NULL,
        "role" "review_role_enum" NOT NULL,
        "rating" integer NOT NULL,
        "comment" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_reviews_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_reviews_booking_reviewer" UNIQUE ("booking_id", "reviewer_id"),
        CONSTRAINT "FK_reviews_trip" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_reviews_booking" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_reviews_reviewer" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_reviews_reviewee" FOREIGN KEY ("reviewee_id") REFERENCES "users"("id") ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS "IDX_reviews_trip_id" ON "reviews" ("trip_id");
      CREATE INDEX IF NOT EXISTS "IDX_reviews_reviewer_id" ON "reviews" ("reviewer_id");
      CREATE INDEX IF NOT EXISTS "IDX_reviews_reviewee_id" ON "reviews" ("reviewee_id");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS "reviews";
      DROP TYPE IF EXISTS "review_role_enum";
    `);
  }
}
