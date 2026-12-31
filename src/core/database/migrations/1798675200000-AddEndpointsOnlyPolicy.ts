import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEndpointsOnlyPolicy1798675200000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`ALTER TABLE trips DROP CONSTRAINT trips_booking_point_policy_check,
      ADD CONSTRAINT trips_booking_point_policy_check CHECK
      (booking_point_policy IN ('ALONG_ROUTE_V1','PUBLISHED_STOPS_V1','ENDPOINTS_ONLY_V1'))`);
  }

  async down(runner: QueryRunner) {
    // Atomic validation refuses rollback while any endpoint-only trip exists.
    await runner.query(`ALTER TABLE trips DROP CONSTRAINT trips_booking_point_policy_check,
      ADD CONSTRAINT trips_booking_point_policy_check CHECK
      (booking_point_policy IN ('ALONG_ROUTE_V1','PUBLISHED_STOPS_V1'))`);
  }
}
