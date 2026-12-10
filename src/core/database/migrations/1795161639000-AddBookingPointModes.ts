import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBookingPointModes1795161639000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE trips ADD COLUMN booking_point_policy text,
        ADD CONSTRAINT trips_booking_point_policy_check
        CHECK (booking_point_policy IN ('PUBLISHED_STOPS_V1', 'ALONG_ROUTE_V1'));
      ALTER TABLE trip_stops ADD COLUMN allows_pickup boolean NOT NULL DEFAULT false,
        ADD COLUMN allows_dropoff boolean NOT NULL DEFAULT false;
      ALTER TABLE bookings ADD COLUMN pickup_stop_id uuid,
        ADD COLUMN dropoff_stop_id uuid,
        ADD CONSTRAINT bookings_stop_pair_check CHECK (
          (pickup_stop_id IS NULL AND dropoff_stop_id IS NULL) OR
          (pickup_stop_id IS NOT NULL AND dropoff_stop_id IS NOT NULL AND pickup_stop_id <> dropoff_stop_id)
        ),
        ADD CONSTRAINT bookings_pickup_stop_fk FOREIGN KEY (trip_id, pickup_stop_id)
          REFERENCES trip_stops (trip_id, id),
        ADD CONSTRAINT bookings_dropoff_stop_fk FOREIGN KEY (trip_id, dropoff_stop_id)
          REFERENCES trip_stops (trip_id, id);
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE bookings DROP COLUMN pickup_stop_id, DROP COLUMN dropoff_stop_id;
      ALTER TABLE trip_stops DROP COLUMN allows_pickup, DROP COLUMN allows_dropoff;
      ALTER TABLE trips DROP COLUMN booking_point_policy;
    `);
  }
}
