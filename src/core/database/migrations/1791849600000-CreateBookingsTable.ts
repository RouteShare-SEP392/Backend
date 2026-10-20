import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBookingsTable1791849600000 implements MigrationInterface {
  name = 'CreateBookingsTable1791849600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "booking_status_enum" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'IN_PROGRESS', 'COMPLETED');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;

      CREATE TABLE IF NOT EXISTS "bookings" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "booking_code" character varying(50) NOT NULL,
        "trip_id" uuid NOT NULL,
        "passenger_id" uuid NOT NULL,
        "pickup_stop_id" uuid NOT NULL,
        "dropoff_stop_id" uuid NOT NULL,
        "seats_booked" integer NOT NULL DEFAULT 1,
        "total_amount" numeric(12,2) NOT NULL,
        "status" "booking_status_enum" NOT NULL DEFAULT 'PENDING',
        "cancellation_reason" text,
        "cancelled_by" uuid,
        "confirmed_at" TIMESTAMP WITH TIME ZONE,
        "cancelled_at" TIMESTAMP WITH TIME ZONE,
        "completed_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_bookings_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_bookings_code" UNIQUE ("booking_code"),
        CONSTRAINT "FK_bookings_trip" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_bookings_passenger" FOREIGN KEY ("passenger_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_bookings_pickup_stop" FOREIGN KEY ("pickup_stop_id") REFERENCES "trip_stops"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_bookings_dropoff_stop" FOREIGN KEY ("dropoff_stop_id") REFERENCES "trip_stops"("id") ON DELETE RESTRICT
      );

      CREATE INDEX IF NOT EXISTS "IDX_bookings_trip_id" ON "bookings" ("trip_id");
      CREATE INDEX IF NOT EXISTS "IDX_bookings_passenger_id" ON "bookings" ("passenger_id");
      CREATE INDEX IF NOT EXISTS "IDX_bookings_status" ON "bookings" ("status");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS "bookings";
      DROP TYPE IF EXISTS "booking_status_enum";
    `);
  }
}
