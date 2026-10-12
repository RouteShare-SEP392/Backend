import { MigrationInterface, QueryRunner } from 'typeorm';
export class AddWaypointDistanceSetting1791763200000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      'INSERT INTO system_settings(setting_key, setting_value) VALUES($1, $2) ON CONFLICT(setting_key) DO NOTHING',
      ['trip.max_waypoint_distance_meters', '1000'],
    );
  }
  async down(): Promise<void> {
    /* Giữ chính sách admin khi rollback ứng dụng. */
  }
}
