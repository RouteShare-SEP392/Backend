import { MigrationInterface, QueryRunner } from "typeorm";
export class CreateSystemSettings1791676800000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      `CREATE TABLE IF NOT EXISTS system_settings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), setting_key varchar(100) UNIQUE NOT NULL, setting_value text NOT NULL, description text, updated_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
    );
    for (const [key, value] of [
      ["min_cost_per_km", "800"],
      ["max_cost_per_km", "2500"],
      ["default_search_radius_meters", "5000"],
      ["min_departure_lead_minutes", "15"],
    ])
      await runner.query(
        "INSERT INTO system_settings(setting_key,setting_value) VALUES($1,$2) ON CONFLICT(setting_key) DO NOTHING",
        [key, value],
      );
  }
  async down(): Promise<void> {
    /* Keep admin configuration when rolling back application code. */
  }
}
