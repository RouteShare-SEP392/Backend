import { MigrationInterface, QueryRunner } from "typeorm";
export class AddTripRouteLegsAndStopWaitSnapshot1791676802000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      "ALTER TABLE trips ADD COLUMN max_stop_wait_minutes_snapshot int CHECK (max_stop_wait_minutes_snapshot BETWEEN 1 AND 1440)",
    );
    await runner.query(
      `CREATE TABLE trip_route_legs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,sequence_order int NOT NULL CHECK(sequence_order>=0),distance_meters int NOT NULL CHECK(distance_meters>0),duration_seconds int NOT NULL CHECK(duration_seconds>0),geometry geometry(LineString,4326) NOT NULL,UNIQUE(trip_id,sequence_order))`,
    );
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query("DROP TABLE trip_route_legs");
    await runner.query(
      "ALTER TABLE trips DROP COLUMN max_stop_wait_minutes_snapshot",
    );
  }
}
