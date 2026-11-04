import { MigrationInterface, QueryRunner } from "typeorm";
export class AddPublishedTripChanges1793836801000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`
  ALTER TABLE trips ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK(revision>0), ADD COLUMN original_departure_time timestamptz, ADD COLUMN replacement_trip_id uuid REFERENCES trips(id);
  UPDATE trips SET original_departure_time=departure_time;
  ALTER TABLE bookings ADD COLUMN original_accepted_pickup_time timestamptz;
  UPDATE bookings SET original_accepted_pickup_time=planned_pickup_time;
  CREATE TABLE trip_changes (
   id uuid PRIMARY KEY DEFAULT gen_random_uuid(), trip_id uuid NOT NULL REFERENCES trips(id),actor_id uuid NOT NULL REFERENCES users(id),client_request_id uuid NOT NULL,
   fingerprint varchar(64) NOT NULL, revision integer NOT NULL,reason_code varchar(40) NOT NULL,explanation varchar(200),
   before_values jsonb NOT NULL,after_values jsonb NOT NULL,affected_booking_ids jsonb NOT NULL,
   replacement_trip_id uuid REFERENCES trips(id),tolerance_minutes integer,created_at timestamptz NOT NULL DEFAULT now(),
   UNIQUE(actor_id,client_request_id)
  );
  CREATE INDEX trip_change_history ON trip_changes(trip_id,created_at DESC,id DESC);
 `);
  }
  async down(r: QueryRunner): Promise<void> {
    await r.query(
      "DROP TABLE trip_changes; ALTER TABLE bookings DROP COLUMN original_accepted_pickup_time; ALTER TABLE trips DROP COLUMN replacement_trip_id,DROP COLUMN original_departure_time,DROP COLUMN revision",
    );
  }
}
