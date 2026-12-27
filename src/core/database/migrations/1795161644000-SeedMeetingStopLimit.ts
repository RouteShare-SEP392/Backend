import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedMeetingStopLimit1795161644000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query("INSERT INTO system_settings (setting_key,setting_value) VALUES ('trip.search_meeting_stop_suggestion_limit','3') ON CONFLICT (setting_key) DO NOTHING");
  }

  // Retain administrator edits on rollback.
  async down(): Promise<void> {}
}
