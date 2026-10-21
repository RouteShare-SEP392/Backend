import { MigrationInterface, QueryRunner } from 'typeorm';

export class BookingCommandsAndNotificationOutbox1792540800000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`
      ALTER TABLE bookings ADD COLUMN client_request_id uuid;
      ALTER TABLE bookings ADD COLUMN request_fingerprint varchar(64);
      ALTER TABLE bookings ADD COLUMN transition_version integer NOT NULL DEFAULT 1 CHECK (transition_version > 0);
      UPDATE bookings SET client_request_id=gen_random_uuid(),
        request_fingerprint=encode(digest(id::text,'sha256'),'hex')
        WHERE client_request_id IS NULL;
      ALTER TABLE bookings ALTER COLUMN client_request_id SET NOT NULL;
      ALTER TABLE bookings ALTER COLUMN request_fingerprint SET NOT NULL;
      ALTER TABLE bookings ADD CONSTRAINT bookings_passenger_request_unique UNIQUE(passenger_id,client_request_id);
      CREATE INDEX bookings_pending_expiry_idx ON bookings(expires_at,id) WHERE status='PENDING';
      CREATE TABLE notification_outbox (
        id uuid PRIMARY KEY, booking_id uuid NOT NULL REFERENCES bookings(id),
        transition_version integer NOT NULL CHECK (transition_version > 0),
        payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        processed_at timestamptz, failed_at timestamptz, last_error text,
        UNIQUE(booking_id,transition_version)
      );
      CREATE INDEX notification_outbox_due_idx ON notification_outbox(next_attempt_at,created_at)
        WHERE processed_at IS NULL AND failed_at IS NULL;
    `);
  }

  async down(r: QueryRunner): Promise<void> {
    await r.query(`DROP TABLE notification_outbox;
      DROP INDEX bookings_pending_expiry_idx;
      ALTER TABLE bookings DROP CONSTRAINT bookings_passenger_request_unique;
      ALTER TABLE bookings DROP COLUMN transition_version;
      ALTER TABLE bookings DROP COLUMN request_fingerprint;
      ALTER TABLE bookings DROP COLUMN client_request_id;`);
  }
}
