import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTripsAndStopsTables1727100000000 implements MigrationInterface {
  name = 'CreateTripsAndStopsTables1727100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "trip_status_enum" AS ENUM ('DRAFT', 'PUBLISHED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;

      DO $$ BEGIN
        CREATE TYPE "stop_type_enum" AS ENUM ('ORIGIN', 'INTERMEDIATE_STOP', 'DESTINATION');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;

      DO $$ BEGIN
        CREATE TYPE "luggage_capacity_enum" AS ENUM ('NO_LUGGAGE', 'SMALL', 'MEDIUM', 'LARGE');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;

      CREATE TABLE IF NOT EXISTS "trips" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "driver_id" uuid NOT NULL,
        "vehicle_id" uuid NOT NULL,
        "departure_time" TIMESTAMP WITH TIME ZONE NOT NULL,
        "estimated_arrival_time" TIMESTAMP WITH TIME ZONE NOT NULL,
        "total_seats_offered" integer NOT NULL,
        "available_seats" integer NOT NULL,
        "luggage_allowed" "luggage_capacity_enum" NOT NULL DEFAULT 'MEDIUM',
        "is_instant_booking" boolean NOT NULL DEFAULT false,
        "route_polyline" text,
        "route_geometry" geometry(LineString, 4326),
        "total_distance_km" numeric(6,2) NOT NULL,
        "total_duration_minutes" integer NOT NULL,
        "status" "trip_status_enum" NOT NULL DEFAULT 'PUBLISHED',
        "driver_notes" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_trips_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_trips_driver" FOREIGN KEY ("driver_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_trips_vehicle" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT
      );

      CREATE INDEX IF NOT EXISTS "IDX_trips_driver_id" ON "trips" ("driver_id");
      CREATE INDEX IF NOT EXISTS "IDX_trips_vehicle_id" ON "trips" ("vehicle_id");
      CREATE INDEX IF NOT EXISTS "IDX_trips_departure_time" ON "trips" ("departure_time");
      CREATE INDEX IF NOT EXISTS "IDX_trips_status" ON "trips" ("status");

      CREATE TABLE IF NOT EXISTS "trip_stops" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "trip_id" uuid NOT NULL,
        "sequence_order" integer NOT NULL,
        "stop_name" character varying(255) NOT NULL,
        "stop_address" text NOT NULL,
        "stop_type" "stop_type_enum" NOT NULL,
        "latitude" numeric(10,7) NOT NULL,
        "longitude" numeric(10,7) NOT NULL,
        "location" geometry(Point, 4326),
        "planned_arrival_time" TIMESTAMP WITH TIME ZONE NOT NULL,
        "planned_departure_time" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_trip_stops_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_trip_stops_sequence" UNIQUE ("trip_id", "sequence_order"),
        CONSTRAINT "FK_trip_stops_trip" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS "IDX_trip_stops_location" ON "trip_stops" USING GIST ("location");

      CREATE TABLE IF NOT EXISTS "trip_pricing" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "trip_id" uuid NOT NULL,
        "base_cost_per_km" numeric(10,2) NOT NULL,
        "total_estimated_fare" numeric(12,2) NOT NULL,
        CONSTRAINT "PK_trip_pricing_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_trip_pricing_trip_id" UNIQUE ("trip_id"),
        CONSTRAINT "FK_trip_pricing_trip" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS "trip_pricing";
      DROP TABLE IF EXISTS "trip_stops";
      DROP TABLE IF EXISTS "trips";
      DROP TYPE IF EXISTS "stop_type_enum";
      DROP TYPE IF EXISTS "trip_status_enum";
    `);
  }
}
