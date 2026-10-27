import { MigrationInterface, QueryRunner } from "typeorm";
export class AddJourneyOperationsAndReviews1793068800000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`ALTER TABLE trips ADD COLUMN actual_completed_at timestamptz, ADD COLUMN platform_fee_percent_snapshot numeric(5,2) NOT NULL DEFAULT 10 CHECK(platform_fee_percent_snapshot BETWEEN 0 AND 100);
   INSERT INTO system_settings(setting_key,setting_value) VALUES('platform_fee_percent','10') ON CONFLICT(setting_key) DO NOTHING;
   ALTER TABLE bookings ADD COLUMN arrived_at timestamptz, ADD COLUMN arrival_location geometry(Point,4326),
   ADD COLUMN arrival_evidence_expires_at timestamptz,ADD COLUMN arrival_dispute_held boolean NOT NULL DEFAULT false,
   ADD COLUMN arrival_sampled_at timestamptz, ADD COLUMN arrival_accuracy_meters numeric,
   ADD COLUMN cancellation_explanation varchar(200), ADD COLUMN cancellation_reason_code varchar(40);
   CREATE TABLE IF NOT EXISTS booking_stop_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid NOT NULL REFERENCES bookings(id),
    trip_leg_id uuid NOT NULL REFERENCES trip_legs(id),route_fraction numeric(12,9) NOT NULL,
    location geometry(Point,4326) NOT NULL,event_type varchar(10) NOT NULL CHECK(event_type IN ('BOARD','ALIGHT')),
    occurred_at timestamptz NOT NULL DEFAULT now(),created_at timestamptz NOT NULL DEFAULT now(),created_by uuid NOT NULL REFERENCES users(id),notes text);
   ALTER TABLE booking_stop_events ADD COLUMN IF NOT EXISTS gps_sampled_at timestamptz,
     ADD COLUMN IF NOT EXISTS gps_accuracy_meters numeric,ADD COLUMN IF NOT EXISTS evidence_expires_at timestamptz,
     ADD COLUMN IF NOT EXISTS dispute_held boolean NOT NULL DEFAULT false;
   ALTER TABLE booking_stop_events ALTER COLUMN location DROP NOT NULL;
   CREATE INDEX journey_event_evidence_expiry ON booking_stop_events(evidence_expires_at,id) WHERE location IS NOT NULL AND NOT dispute_held;
   CREATE INDEX journey_arrival_evidence_expiry ON bookings(arrival_evidence_expires_at,id) WHERE arrival_location IS NOT NULL AND NOT arrival_dispute_held;
   CREATE UNIQUE INDEX IF NOT EXISTS booking_stop_event_once ON booking_stop_events(booking_id,event_type);
   CREATE TABLE trip_operation_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),trip_id uuid NOT NULL REFERENCES trips(id),
    stop_id uuid NOT NULL REFERENCES trip_stops(id),event_type varchar(16) NOT NULL CHECK(event_type IN ('REST_ARRIVE','REST_DEPART')),
    occurred_at timestamptz NOT NULL DEFAULT now(),created_by uuid NOT NULL REFERENCES users(id),UNIQUE(trip_id,stop_id,event_type));
   CREATE TABLE IF NOT EXISTS reviews(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),trip_id uuid NOT NULL REFERENCES trips(id),
    booking_id uuid NOT NULL REFERENCES bookings(id),reviewer_id uuid NOT NULL REFERENCES users(id),reviewee_id uuid NOT NULL REFERENCES users(id),
    role varchar(20) NOT NULL,rating integer NOT NULL,comment text,created_at timestamptz NOT NULL DEFAULT now());
   ALTER TABLE reviews ADD COLUMN IF NOT EXISTS feedback_codes jsonb NOT NULL DEFAULT '[]';
   ALTER TABLE reviews ADD CONSTRAINT journey_review_stars CHECK(rating BETWEEN 1 AND 5) NOT VALID;
   CREATE INDEX journey_review_aggregate ON reviews(reviewee_id,role);
   CREATE UNIQUE INDEX IF NOT EXISTS journey_review_once ON reviews(booking_id,reviewer_id);
   CREATE TABLE review_invitations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid NOT NULL REFERENCES bookings(id),
    recipient_id uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),acknowledged_at timestamptz,
    UNIQUE(booking_id,recipient_id));
   CREATE INDEX review_invitation_inbox ON review_invitations(recipient_id,created_at) WHERE acknowledged_at IS NULL;`);
  }
  async down(): Promise<void> {
    throw new Error(
      "Cần kế hoạch rollback bảo toàn sự kiện hành trình và đánh giá.",
    );
  }
}
