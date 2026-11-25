import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateConductDecisions1795161609000 implements MigrationInterface {
  async up(db: QueryRunner): Promise<void> {
    await db.query(`CREATE TABLE conduct_decisions (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users(id),
      admin_id uuid NOT NULL REFERENCES users(id),
      role text NOT NULL CHECK (role IN ('PASSENGER','DRIVER')),
      trip_id uuid NOT NULL REFERENCES trips(id),
      booking_id uuid REFERENCES bookings(id),
      code text NOT NULL, title text NOT NULL,
      delta integer NOT NULL CHECK (delta BETWEEN -4 AND 4 AND delta <> 0),
      reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1000),
      occurred_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      reverses uuid UNIQUE REFERENCES conduct_decisions(id),
      CHECK ((delta > 0) = (reverses IS NOT NULL)),
      CHECK (role <> 'PASSENGER' OR booking_id IS NOT NULL)
    );
    CREATE UNIQUE INDEX conduct_one_deduction_per_trip ON conduct_decisions(user_id,role,trip_id) WHERE delta < 0;
    CREATE INDEX conduct_owner_history ON conduct_decisions(user_id,role,created_at DESC,id DESC);`);
  }

  async down(db: QueryRunner): Promise<void> {
    await db.query('DROP TABLE conduct_decisions');
  }
}
