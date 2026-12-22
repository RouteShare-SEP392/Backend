import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedRouteMatching1795161643000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO system_settings (setting_key, setting_value) VALUES
        ('default_search_radius_meters', '5000'),
        ('trip.search_time_window_minutes', '60'),
        ('trip.search_best_match_radius_meters', '2000'),
        ('trip.search_trip_limit', '100')
      ON CONFLICT (setting_key) DO NOTHING
    `);
  }

  // Keep operator values on rollback. Older registries ignore these keys.
  async down(): Promise<void> {}
}
