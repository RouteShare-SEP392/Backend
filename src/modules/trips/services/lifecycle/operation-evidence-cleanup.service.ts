import { Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";
@Injectable()
export class OperationEvidenceCleanupService {
  constructor(private readonly db: DataSource) {}
  async clean(): Promise<void> {
    await this.db.transaction(async (m) => {
      await m.query(`WITH old AS (SELECT id FROM booking_stop_events WHERE evidence_expires_at<=clock_timestamp() AND NOT dispute_held AND location IS NOT NULL ORDER BY evidence_expires_at,id LIMIT 500 FOR UPDATE SKIP LOCKED)
    UPDATE booking_stop_events e SET location=NULL,gps_sampled_at=NULL,gps_accuracy_meters=NULL FROM old WHERE e.id=old.id`);
      await m.query(`WITH old AS (SELECT id FROM bookings WHERE arrival_evidence_expires_at<=clock_timestamp() AND NOT arrival_dispute_held AND arrival_location IS NOT NULL ORDER BY arrival_evidence_expires_at,id LIMIT 500 FOR UPDATE SKIP LOCKED)
    UPDATE bookings b SET arrival_location=NULL,arrival_sampled_at=NULL,arrival_accuracy_meters=NULL FROM old WHERE b.id=old.id`);
      await m.query(
        `WITH old AS (SELECT id FROM booking_early_dropoff_quotes WHERE evidence_expires_at<=clock_timestamp() AND NOT dispute_held AND location IS NOT NULL ORDER BY evidence_expires_at,id LIMIT 500 FOR UPDATE SKIP LOCKED) UPDATE booking_early_dropoff_quotes q SET location=NULL FROM old WHERE q.id=old.id`,
      );
      await m.query(
        `WITH old AS (SELECT trip_id FROM trip_interruptions WHERE evidence_expires_at<=clock_timestamp() AND NOT dispute_held AND location IS NOT NULL ORDER BY evidence_expires_at,trip_id LIMIT 500 FOR UPDATE SKIP LOCKED) UPDATE trip_interruptions t SET location=NULL FROM old WHERE t.trip_id=old.trip_id`,
      );
      await m.query(
        `WITH expired AS (
           SELECT position FROM booking_chat_messages
           WHERE expires_at <= statement_timestamp()
           ORDER BY expires_at, position
           LIMIT 500 FOR UPDATE SKIP LOCKED
         )
         DELETE FROM booking_chat_messages msg USING expired
         WHERE msg.position = expired.position`,
      );
      await m.query(
        `WITH expired AS (
           SELECT report_id, message_id FROM booking_incident_evidence
           WHERE expires_at <= statement_timestamp()
           ORDER BY expires_at, report_id, message_id
           LIMIT 500 FOR UPDATE SKIP LOCKED
         )
         DELETE FROM booking_incident_evidence evidence USING expired
         WHERE evidence.report_id = expired.report_id AND evidence.message_id = expired.message_id`,
      );
      await m.query(
        `WITH expired AS (
           SELECT case_id, message_id FROM support_case_evidence WHERE expires_at <= statement_timestamp()
           ORDER BY expires_at, case_id, message_id LIMIT 500 FOR UPDATE SKIP LOCKED
         )
         DELETE FROM support_case_evidence evidence USING expired
         WHERE evidence.case_id = expired.case_id AND evidence.message_id = expired.message_id`,
      );
    });
  }
}
