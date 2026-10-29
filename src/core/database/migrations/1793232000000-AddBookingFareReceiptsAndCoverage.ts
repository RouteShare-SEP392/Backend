import { MigrationInterface, QueryRunner } from "typeorm";

export class AddBookingFareReceiptsAndCoverage1793232000000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`
      ALTER TABLE trips ADD COLUMN journey_fare_policy_version smallint CHECK(journey_fare_policy_version IS NULL OR journey_fare_policy_version=2);
      ALTER TABLE trips ALTER COLUMN journey_fare_policy_version SET DEFAULT 2;
      ALTER TABLE bookings ADD COLUMN receipt_confirmed_at timestamptz,
        ADD COLUMN receipt_confirmed_by uuid REFERENCES users(id),
        ADD COLUMN receipt_confirmed_amount numeric(12,2),
        ADD COLUMN no_payment_reason varchar(32),
        ADD COLUMN unpaid_reported_at timestamptz,
        ADD COLUMN unpaid_reported_by uuid REFERENCES users(id),
        ADD COLUMN unpaid_report_note varchar(200),
        ADD CONSTRAINT booking_receipt_complete CHECK (
          (receipt_confirmed_at IS NULL AND receipt_confirmed_by IS NULL AND receipt_confirmed_amount IS NULL)
          OR (receipt_confirmed_at IS NOT NULL AND receipt_confirmed_by IS NOT NULL AND receipt_confirmed_amount > 0 AND total_amount IS NOT NULL AND fare_status='FINALIZED' AND receipt_confirmed_amount=total_amount AND no_payment_reason IS NULL));
      CREATE UNIQUE INDEX IF NOT EXISTS settlement_booking_trip ON bookings(id,trip_id);
      CREATE UNIQUE INDEX IF NOT EXISTS settlement_leg_trip ON trip_legs(id,trip_id);
      CREATE TABLE booking_fare_allocations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),trip_id uuid NOT NULL,booking_id uuid NOT NULL,
        trip_leg_id uuid NOT NULL,start_fraction numeric(12,9) NOT NULL,end_fraction numeric(12,9) NOT NULL,
        base_amount numeric(12,2) NOT NULL CHECK(base_amount>=0),forward boolean NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY(booking_id,trip_id) REFERENCES bookings(id,trip_id),
        FOREIGN KEY(trip_leg_id,trip_id) REFERENCES trip_legs(id,trip_id),
        CHECK(start_fraction>=0 AND end_fraction<=1 AND start_fraction<end_fraction),
        UNIQUE(booking_id,trip_leg_id,start_fraction,end_fraction)
      );
      CREATE INDEX booking_fare_coverage ON booking_fare_allocations(trip_id,trip_leg_id) WHERE forward;
      CREATE TABLE booking_early_dropoff_quotes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),trip_id uuid NOT NULL,booking_id uuid NOT NULL,
        proposed_by uuid NOT NULL REFERENCES users(id),trip_leg_id uuid NOT NULL,route_fraction numeric(12,9) NOT NULL CHECK(route_fraction BETWEEN 0 AND 1),
        location geometry(Point,4326),reason varchar(200),revision varchar(64) NOT NULL,
        evidence_expires_at timestamptz NOT NULL DEFAULT (now()+interval '30 days'),dispute_held boolean NOT NULL DEFAULT false,
        total_amount numeric(12,2) NOT NULL CHECK(total_amount>=0),remaining_obligation_amount numeric(12,2) NOT NULL CHECK(remaining_obligation_amount>=0),
        accepted_at timestamptz,completed_at timestamptz,superseded_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY(booking_id,trip_id) REFERENCES bookings(id,trip_id),
        FOREIGN KEY(trip_leg_id,trip_id) REFERENCES trip_legs(id,trip_id)
      );
      CREATE INDEX early_dropoff_booking ON booking_early_dropoff_quotes(booking_id,created_at);
      CREATE TABLE trip_interruptions (
        trip_id uuid PRIMARY KEY REFERENCES trips(id),created_by uuid NOT NULL REFERENCES users(id),
        reason varchar(32) NOT NULL CHECK(reason='VEHICLE_BREAKDOWN'),explanation varchar(200),
        location geometry(Point,4326),occurred_at timestamptz NOT NULL DEFAULT now(),
        evidence_expires_at timestamptz NOT NULL DEFAULT (now()+interval '30 days'),dispute_held boolean NOT NULL DEFAULT false
      );
      ALTER TABLE bookings ADD CONSTRAINT booking_no_payment_reason CHECK(no_payment_reason IS NULL OR no_payment_reason IN ('COVERED','BREAKDOWN','ZERO'));
    `);
  }
  async down(): Promise<void> {
    throw new Error(
      "Cần kế hoạch bảo toàn dữ liệu thu tiền và phân bổ chi phí.",
    );
  }
}
