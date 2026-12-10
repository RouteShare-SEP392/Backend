import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBookingPointModes1795161639000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE trips ADD COLUMN booking_point_policy text,
        ADD CONSTRAINT trips_booking_point_policy_check
        CHECK (booking_point_policy IN ('PUBLISHED_STOPS_V1', 'ALONG_ROUTE_V1'));
      ALTER TABLE trip_stops ADD COLUMN allows_pickup boolean NOT NULL DEFAULT false,
        ADD COLUMN allows_dropoff boolean NOT NULL DEFAULT false;
      CREATE UNIQUE INDEX IF NOT EXISTS trip_stops_trip_id_id_unique ON trip_stops (trip_id, id);
      ALTER TABLE bookings ADD COLUMN published_pickup_stop_id uuid,
        ADD COLUMN published_dropoff_stop_id uuid,
        ADD CONSTRAINT bookings_stop_pair_check CHECK (
          (published_pickup_stop_id IS NULL AND published_dropoff_stop_id IS NULL) OR
          (published_pickup_stop_id IS NOT NULL AND published_dropoff_stop_id IS NOT NULL AND published_pickup_stop_id <> published_dropoff_stop_id)
        ),
        ADD CONSTRAINT bookings_pickup_stop_fk FOREIGN KEY (trip_id, published_pickup_stop_id)
          REFERENCES trip_stops (trip_id, id),
        ADD CONSTRAINT bookings_dropoff_stop_fk FOREIGN KEY (trip_id, published_dropoff_stop_id)
          REFERENCES trip_stops (trip_id, id);
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE bookings DROP COLUMN published_pickup_stop_id, DROP COLUMN published_dropoff_stop_id;
      ALTER TABLE trip_stops DROP COLUMN allows_pickup, DROP COLUMN allows_dropoff;
      ALTER TABLE trips DROP COLUMN booking_point_policy;
    `);
  }
}
