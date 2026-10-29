import { MigrationInterface, QueryRunner } from "typeorm";

export class ReconcileSystemSettingsDefaults1792890000000
  implements MigrationInterface
{
  async up(runner: QueryRunner): Promise<void> {
    for (const [key, value, description] of [
      ["min_cost_per_km", "800", "minCostPerKm"],
      ["max_cost_per_km", "2500", "maxCostPerKm"],
      [
        "default_search_radius_meters",
        "5000",
        "defaultSearchRadiusMeters",
      ],
      ["min_departure_lead_minutes", "15", "minDepartureLeadMinutes"],
      ["trip.max_stop_wait_minutes", "30", "maxStopWaitMinutes"],
      [
        "trip.max_waypoint_distance_meters",
        "1000",
        "maxWaypointDistanceMeters",
      ],
    ]) {
      await runner.query(
        `INSERT INTO system_settings(setting_key, setting_value, description)
         VALUES($1, $2, $3)
         ON CONFLICT(setting_key) DO NOTHING`,
        [key, value, description],
      );
    }
  }

  async down(): Promise<void> {
    /* Defaults are valid administrator configuration; do not delete them. */
  }
}
