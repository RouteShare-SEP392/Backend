import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRecurringEnrollmentAutomation1794355200000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`
      ALTER TABLE recurring_trip_templates
        ADD COLUMN publication_mode varchar(20) NOT NULL DEFAULT 'REMINDER_ONLY'
          CHECK(publication_mode IN ('REMINDER_ONLY','AUTOMATIC')),
        ADD COLUMN automation_authorization_version integer NOT NULL DEFAULT 0 CHECK(automation_authorization_version>=0),
        ADD COLUMN automation_authorized_at timestamptz,
        ADD COLUMN next_check_at timestamptz;
      CREATE INDEX recurring_template_due ON recurring_trip_templates(next_check_at,id) WHERE next_check_at IS NOT NULL;
      ALTER TABLE recurring_trip_occurrences ADD CONSTRAINT recurring_occurrence_template_identity UNIQUE(id,template_id);

      CREATE TABLE recurring_trip_enrollments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), template_id uuid NOT NULL REFERENCES recurring_trip_templates(id),
        passenger_id uuid NOT NULL REFERENCES users(id), mode varchar(20) NOT NULL CHECK(mode IN ('AUTO_BOOK','REMIND_TO_BOOK')),
        status varchar(24) NOT NULL DEFAULT 'PENDING_APPROVAL'
          CHECK(status IN ('PENDING_APPROVAL','APPROVED','NEEDS_CONSENT','REJECTED','STOPPED')),
        version integer NOT NULL DEFAULT 1 CHECK(version>0), template_version integer NOT NULL CHECK(template_version>0),
        scope jsonb NOT NULL, approved_scope jsonb, consent_version integer NOT NULL DEFAULT 1 CHECK(consent_version>0),
        approved_consent_version integer, seats_booked integer NOT NULL CHECK(seats_booked BETWEEN 1 AND 4),
        route_positions jsonb, approved_at timestamptz, stopped_at timestamptz, stopped_by uuid REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(id,template_id), UNIQUE(id,template_id,passenger_id)
      );
      CREATE UNIQUE INDEX recurring_enrollment_active_holder ON recurring_trip_enrollments(template_id,passenger_id)
        WHERE status IN ('PENDING_APPROVAL','APPROVED','NEEDS_CONSENT');
      CREATE INDEX recurring_enrollment_owner ON recurring_trip_enrollments(passenger_id,created_at DESC,id DESC);
      CREATE INDEX recurring_enrollment_demand ON recurring_trip_enrollments(template_id,status,id);

      CREATE TABLE recurring_trip_enrollment_exceptions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), enrollment_id uuid NOT NULL REFERENCES recurring_trip_enrollments(id),
        from_local_date date NOT NULL, through_local_date date NOT NULL CHECK(through_local_date>=from_local_date),
        reason varchar(32) NOT NULL CHECK(reason IN ('SKIPPED','CANCELLED','DECLINED')),
        actor_id uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(enrollment_id,from_local_date,through_local_date,reason)
      );
      CREATE INDEX recurring_enrollment_exception_dates ON recurring_trip_enrollment_exceptions(enrollment_id,from_local_date,through_local_date);

      CREATE UNIQUE INDEX recurring_booking_identity ON bookings(id,trip_id,passenger_id);
      CREATE TABLE recurring_trip_enrollment_occurrences (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), enrollment_id uuid NOT NULL, occurrence_id uuid NOT NULL,
        template_id uuid NOT NULL, passenger_id uuid NOT NULL, trip_id uuid NOT NULL REFERENCES trips(id),
        seats_booked integer NOT NULL CHECK(seats_booked BETWEEN 1 AND 4), spans jsonb NOT NULL DEFAULT '[]',
        consent_snapshot jsonb NOT NULL, priority_until timestamptz, released_at timestamptz,
        release_reason varchar(32) CHECK(release_reason IN ('CLAIMED','DECLINED','EXPIRED','STOPPED','SKIPPED','CONSENT_INVALIDATED','TRIP_TERMINATED','SEATS_UNAVAILABLE','PASSENGER_SCHEDULE_CONFLICT','EXISTING_BOOKING')),
        state varchar(16) NOT NULL DEFAULT 'READY' CHECK(state IN ('READY','INVITED','BOOKED','SKIPPED','BLOCKED','OBSOLETE')),
        reason_code varchar(40), booking_id uuid, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(enrollment_id,occurrence_id),
        FOREIGN KEY(enrollment_id,template_id,passenger_id) REFERENCES recurring_trip_enrollments(id,template_id,passenger_id),
        FOREIGN KEY(occurrence_id,template_id) REFERENCES recurring_trip_occurrences(id,template_id),
        FOREIGN KEY(booking_id,trip_id,passenger_id) REFERENCES bookings(id,trip_id,passenger_id),
        CHECK(jsonb_typeof(spans)='array'), CHECK((released_at IS NULL)=(release_reason IS NULL)),
        CHECK(state<>'BOOKED' OR booking_id IS NOT NULL)
      );
      CREATE UNIQUE INDEX recurring_enrollment_real_booking ON recurring_trip_enrollment_occurrences(booking_id) WHERE booking_id IS NOT NULL;
      CREATE INDEX recurring_priority_active_trip ON recurring_trip_enrollment_occurrences(trip_id,priority_until,id) WHERE released_at IS NULL;
      CREATE INDEX recurring_enrollment_dated_history ON recurring_trip_enrollment_occurrences(enrollment_id,created_at DESC,id DESC);

      CREATE TABLE recurring_trip_enrollment_changes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), enrollment_id uuid NOT NULL REFERENCES recurring_trip_enrollments(id),
        actor_id uuid NOT NULL REFERENCES users(id), client_request_id uuid NOT NULL, fingerprint varchar(64) NOT NULL,
        operation varchar(32) NOT NULL, before_values jsonb, after_values jsonb NOT NULL, result jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(actor_id,client_request_id)
      );
      CREATE INDEX recurring_enrollment_change_history ON recurring_trip_enrollment_changes(enrollment_id,created_at DESC,id DESC);

      CREATE TABLE recurring_work_outbox (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), operation_key varchar(240) NOT NULL UNIQUE,
        kind varchar(40) NOT NULL CHECK(kind IN ('GENERATE_BATCH','PROCESS_ENROLLMENT_OCCURRENCE','SEND_PUBLICATION_REMINDER')),
        template_id uuid NOT NULL REFERENCES recurring_trip_templates(id), template_version integer NOT NULL CHECK(template_version>0),
        authorization_version integer NOT NULL CHECK(authorization_version>=0), enrollment_id uuid, occurrence_id uuid,
        dates jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(dates)='array'),
        state varchar(16) NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','RUNNING','DONE','BLOCKED','OBSOLETE','FAILED')),
        due_at timestamptz NOT NULL, retry_at timestamptz NOT NULL DEFAULT now(),
        lease_token uuid, lease_until timestamptz, attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
        dispatch_generation integer NOT NULL DEFAULT 0 CHECK(dispatch_generation>=0), dispatched_at timestamptz,
        result jsonb, last_error_code varchar(40), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY(enrollment_id,template_id) REFERENCES recurring_trip_enrollments(id,template_id),
        FOREIGN KEY(occurrence_id,template_id) REFERENCES recurring_trip_occurrences(id,template_id),
        CHECK((state='RUNNING' AND lease_token IS NOT NULL AND lease_until IS NOT NULL)
          OR (state<>'RUNNING' AND lease_token IS NULL AND lease_until IS NULL)),
        CHECK(kind<>'PROCESS_ENROLLMENT_OCCURRENCE' OR (enrollment_id IS NOT NULL AND occurrence_id IS NOT NULL))
      );
      CREATE INDEX recurring_work_due ON recurring_work_outbox(retry_at,due_at,id) WHERE state='PENDING';
      CREATE INDEX recurring_work_expired_lease ON recurring_work_outbox(lease_until,id) WHERE state='RUNNING';
      CREATE INDEX recurring_work_template_history ON recurring_work_outbox(template_id,created_at DESC,id DESC);
    `);
    for (const [key,value] of [
      ['recurring.passenger_priority_minutes','360'], ['recurring.driver_check_local_time','18:00'],
      ['recurring.driver_reminder_lead_minutes','2880'],
    ]) await r.query('INSERT INTO system_settings(setting_key,setting_value) VALUES($1,$2) ON CONFLICT(setting_key) DO NOTHING', [key,value]);
  }

  async down(r: QueryRunner): Promise<void> {
    const [row] = await r.query(`SELECT EXISTS(SELECT 1 FROM recurring_trip_enrollments)
      OR EXISTS(SELECT 1 FROM recurring_work_outbox)
      OR EXISTS(SELECT 1 FROM recurring_trip_templates WHERE automation_authorization_version>0) AS retained`);
    if (row.retained) throw new Error('Còn dữ liệu đăng ký định kỳ; không thể hoàn tác mà mất lịch sử.');
    await r.query(`DROP TABLE recurring_work_outbox,recurring_trip_enrollment_changes,recurring_trip_enrollment_occurrences,
      recurring_trip_enrollment_exceptions,recurring_trip_enrollments;
      DROP INDEX recurring_booking_identity;
      ALTER TABLE recurring_trip_occurrences DROP CONSTRAINT recurring_occurrence_template_identity;
      ALTER TABLE recurring_trip_templates DROP COLUMN publication_mode,DROP COLUMN automation_authorization_version,
        DROP COLUMN automation_authorized_at,DROP COLUMN next_check_at;`);
    // Retain administrator settings on application rollback.
  }
}
