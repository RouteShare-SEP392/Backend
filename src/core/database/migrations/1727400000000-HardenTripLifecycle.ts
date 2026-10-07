import { MigrationInterface, QueryRunner } from 'typeorm';

export class HardenTripLifecycle1727400000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    // Follow the column's actual enum name (migration-created or legacy TypeORM).
    await runner.query(`DO $$ DECLARE enum_schema text; enum_name text; BEGIN
      SELECT n.nspname, t.typname INTO enum_schema, enum_name
      FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE a.attrelid = 'trips'::regclass AND a.attname = 'status';
      EXECUTE format('ALTER TYPE %I.%I ADD VALUE IF NOT EXISTS %L', enum_schema, enum_name, 'EXPIRED');
    END $$`);
    await runner.query(`
      ALTER TABLE trips ADD COLUMN IF NOT EXISTS cancellation_reason text;
      ALTER TABLE trips ADD COLUMN IF NOT EXISTS cancelled_by uuid;
      ALTER TABLE driver_profiles ADD COLUMN IF NOT EXISTS no_show_strike_count integer NOT NULL DEFAULT 0;
      ALTER TABLE driver_profiles ADD COLUMN IF NOT EXISTS suspended_until timestamptz;
      DO $$ BEGIN
        CREATE TYPE driver_violations_violation_type_enum AS ENUM ('NO_SHOW_WITH_PASSENGERS', 'EXPIRED_WITHOUT_PASSENGERS', 'LATE_CANCELLATION', 'PASSENGER_REPORT');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      DO $$ BEGIN
        CREATE TYPE driver_violations_penalty_action_enum AS ENUM ('NONE', 'WARNING_SENT', 'SUSPENDED_24H', 'SUSPENDED_72H', 'REVOKED_DRIVER_LICENSE');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
      CREATE TABLE IF NOT EXISTS driver_violations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        driver_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        trip_id uuid NOT NULL,
        violation_type driver_violations_violation_type_enum NOT NULL,
        penalty_action driver_violations_penalty_action_enum NOT NULL DEFAULT 'NONE',
        affected_passengers_count integer NOT NULL DEFAULT 0,
        penalty_until timestamptz,
        is_forgiven boolean NOT NULL DEFAULT false,
        forgiven_by uuid,
        forgiven_reason text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS IDX_driver_violations_driver_type ON driver_violations(driver_id, violation_type);
      CREATE INDEX IF NOT EXISTS IDX_driver_violations_trip ON driver_violations(trip_id);
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_driver_violations_trip_type" ON driver_violations(trip_id, violation_type);
    `);
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DROP TABLE IF EXISTS driver_violations;
      DROP TYPE IF EXISTS driver_violations_penalty_action_enum;
      DROP TYPE IF EXISTS driver_violations_violation_type_enum;
      ALTER TABLE driver_profiles DROP COLUMN IF EXISTS suspended_until;
      ALTER TABLE driver_profiles DROP COLUMN IF EXISTS no_show_strike_count;
      ALTER TABLE trips DROP COLUMN IF EXISTS cancelled_by;
      ALTER TABLE trips DROP COLUMN IF EXISTS cancellation_reason;
    `);
    // PostgreSQL cannot remove an enum value safely without rewriting existing rows.
    // Keep EXPIRED so rollback does not destroy historical trip statuses.
  }
}
