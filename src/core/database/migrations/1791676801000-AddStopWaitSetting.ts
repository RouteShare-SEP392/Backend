import { MigrationInterface, QueryRunner } from "typeorm";
export class AddStopWaitSetting1791676801000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      "INSERT INTO system_settings(setting_key,setting_value) VALUES($1,$2) ON CONFLICT(setting_key) DO NOTHING",
      ["trip.max_stop_wait_minutes", "30"],
    );
  }
  async down(): Promise<void> {
    /* Never delete an admin's configured policy during a code rollback. */
  }
}
