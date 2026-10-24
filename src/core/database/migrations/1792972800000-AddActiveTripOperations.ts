import { MigrationInterface, QueryRunner } from "typeorm";
export class AddActiveTripOperations1792972800000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`ALTER TABLE trips ADD COLUMN actual_started_at timestamptz;
    ALTER TABLE bookings ADD COLUMN late_cancellation_eligible_at timestamptz;
    ALTER TABLE bookings DROP CONSTRAINT bookings_rejection_reason_code_check;
    ALTER TABLE bookings ADD CONSTRAINT bookings_rejection_reason_code_check CHECK (rejection_reason_code IS NULL OR rejection_reason_code IN ('DRIVER_DECLINED','SEATS_UNAVAILABLE','PICKUP_PASSED'));
    CREATE INDEX trips_active_driver_idx ON trips(driver_id) WHERE status='IN_PROGRESS';`);
    for (const [key, value] of [
      ["upload_seconds", "5"],
      ["stationary_seconds", "15"],
      ["viewer_poll_seconds", "5"],
      ["gps_max_age_seconds", "30"],
      ["gps_future_skew_seconds", "5"],
      ["gps_accuracy_meters", "50"],
      ["proximity_meters", "150"],
      ["off_route_meters", "100"],
      ["passed_pickup_meters", "100"],
    ])
      await r.query(
        "INSERT INTO system_settings(setting_key,setting_value) VALUES($1,$2) ON CONFLICT(setting_key) DO NOTHING",
        [`active.${key}`, value],
      );
  }
  async down(r: QueryRunner): Promise<void> {
    const [used] = await r.query(
      `SELECT EXISTS(SELECT 1 FROM bookings WHERE rejection_reason_code='PICKUP_PASSED') AS present`,
    );
    if (used.present)
      throw new Error(
        "Không thể hạ schema khi đã có yêu cầu đóng do xe đi qua điểm đón.",
      );
    await r.query(`ALTER TABLE bookings DROP CONSTRAINT bookings_rejection_reason_code_check;
    ALTER TABLE bookings ADD CONSTRAINT bookings_rejection_reason_code_check CHECK (rejection_reason_code IS NULL OR rejection_reason_code IN ('DRIVER_DECLINED','SEATS_UNAVAILABLE'));
    DROP INDEX trips_active_driver_idx;
    ALTER TABLE bookings DROP COLUMN late_cancellation_eligible_at;
    ALTER TABLE trips DROP COLUMN actual_started_at;`);
  }
}
