import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDriverAndVehicleTables1726900000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Enums
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE verification_status AS ENUM ('NOT_SUBMITTED', 'PENDING', 'APPROVED', 'REJECTED');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE driver_verification_type AS ENUM ('IDENTITY_CARD', 'DRIVER_LICENSE');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE license_class AS ENUM ('A1', 'A2', 'A', 'B1', 'B2', 'B', 'C', 'D', 'E');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE vehicle_type AS ENUM ('CAR_4_SEATS', 'CAR_7_SEATS', 'MOTORBIKE');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE vehicle_verification_type AS ENUM ('VEHICLE_REGISTRATION');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    // 2. Table: driver_profiles
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS driver_profiles (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        bio TEXT,
        experience_years INT NOT NULL DEFAULT 0,
        verification_status verification_status NOT NULL DEFAULT 'NOT_SUBMITTED',
        verified_at TIMESTAMPTZ,
        rejection_reason TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    // 3. Table: driver_verifications
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS driver_verifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        driver_profile_id UUID NOT NULL REFERENCES driver_profiles(id) ON DELETE CASCADE,
        type driver_verification_type NOT NULL,
        license_class license_class,
        document_number VARCHAR(50) NOT NULL,
        front_photo_url VARCHAR(500) NOT NULL,
        back_photo_url VARCHAR(500),
        status verification_status NOT NULL DEFAULT 'PENDING',
        reject_reason TEXT,
        reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_driver_verifications_driver_type 
      ON driver_verifications(driver_profile_id, type);
    `);

    // 4. Table: vehicles
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS vehicles (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        driver_profile_id UUID NOT NULL REFERENCES driver_profiles(id) ON DELETE CASCADE,
        make VARCHAR(100) NOT NULL,
        model VARCHAR(100) NOT NULL,
        year INT,
        color VARCHAR(50) NOT NULL,
        plate_number VARCHAR(20) UNIQUE NOT NULL,
        vehicle_type vehicle_type NOT NULL DEFAULT 'CAR_4_SEATS',
        seat_capacity INT NOT NULL DEFAULT 3,
        photo_url VARCHAR(500),
        comfort_features TEXT[] DEFAULT '{}',
        verification_status verification_status NOT NULL DEFAULT 'NOT_SUBMITTED',
        verified_at TIMESTAMPTZ,
        reject_reason TEXT,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    // 5. Table: vehicle_verifications
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS vehicle_verifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
        document_type vehicle_verification_type NOT NULL DEFAULT 'VEHICLE_REGISTRATION',
        document_number VARCHAR(50) NOT NULL,
        front_photo_url VARCHAR(500) NOT NULL,
        back_photo_url VARCHAR(500),
        status verification_status NOT NULL DEFAULT 'PENDING',
        reject_reason TEXT,
        reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_vehicle_verifications_vehicle_type 
      ON vehicle_verifications(vehicle_id, document_type);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS vehicle_verifications CASCADE;`);
    await queryRunner.query(`DROP TABLE IF EXISTS vehicles CASCADE;`);
    await queryRunner.query(`DROP TABLE IF EXISTS driver_verifications CASCADE;`);
    await queryRunner.query(`DROP TABLE IF EXISTS driver_profiles CASCADE;`);
    await queryRunner.query(`DROP TYPE IF EXISTS vehicle_verification_type;`);
    await queryRunner.query(`DROP TYPE IF EXISTS vehicle_type;`);
    await queryRunner.query(`DROP TYPE IF EXISTS license_class;`);
    await queryRunner.query(`DROP TYPE IF EXISTS driver_verification_type;`);
    await queryRunner.query(`DROP TYPE IF EXISTS verification_status;`);
  }
}
