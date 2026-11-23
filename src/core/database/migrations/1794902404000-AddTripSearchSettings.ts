import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTripSearchSettings1794902404000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`INSERT INTO system_settings(setting_key, setting_value) VALUES
      ('trip.search_time_window_minutes', '60'), ('trip.search_best_match_radius_meters', '2000')
      ON CONFLICT (setting_key) DO NOTHING`);
  }

  async down(): Promise<void> {
    // Preserve administrator configuration on application rollback.
  }
}
