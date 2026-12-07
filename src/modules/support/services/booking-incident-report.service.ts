import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { isUUID } from "class-validator";
import { DataSource } from "typeorm";
import type {
  BookingIncidentReport,
  BookingIncidentReportDetail,
} from "../dto/booking-incident-report.dto";
import type { BookingChatMessage } from "../../chat/dto/booking-chat-history.dto";
import { ChatReportEvidenceReader } from "../../chat/services/chat-report-evidence.reader";

const REPORT_FIELDS =
  'id, booking_id AS "bookingId", enrollment_id AS "enrollmentId", reporter_id AS "reporterId", description, created_at AS "createdAt"';

const ADMIN_FIELDS = `${REPORT_FIELDS}, assigned_admin_id AS "assignedAdminId",
  claimed_at AS "claimedAt", resolved_at AS "resolvedAt"`;

@Injectable()
export class BookingIncidentReportService {
  constructor(
    private readonly db: DataSource,
    private readonly evidence: ChatReportEvidenceReader,
  ) {}

  async submit(
    actor: string,
    bookingId: string,
    requestId: string,
    text: string,
  ): Promise<BookingIncidentReport> {
    return this.submitSubject(actor, bookingId, requestId, text, false);
  }

  async submitEnrollment(
    actor: string,
    enrollmentId: string,
    requestId: string,
    text: string,
  ): Promise<BookingIncidentReport> {
    return this.submitSubject(actor, enrollmentId, requestId, text, true);
  }

  private async submitSubject(
    actor: string,
    bookingId: string,
    requestId: string,
    text: string,
    enrollment: boolean,
  ): Promise<BookingIncidentReport> {
    const description = text.trim();
    if (
      !isUUID(bookingId) ||
      !isUUID(requestId) ||
      !description ||
      description.length > 2000 ||
      description.includes("\0")
    ) {
      throw new BadRequestException("Nội dung báo cáo không hợp lệ.");
    }

    const [report]: BookingIncidentReport[] = await this.db.query(
      `WITH accepted AS (
         INSERT INTO booking_incident_reports (${enrollment ? "enrollment_id" : "booking_id"}, reporter_id, client_request_id, description)
         ${
           enrollment
             ? `SELECT e.id, $2, $3, $4 FROM recurring_trip_enrollments e
              JOIN recurring_trip_templates template ON template.id = e.template_id
              WHERE e.id = $1 AND e.approved_at IS NOT NULL AND $2::uuid IN (e.passenger_id, template.owner_id)`
             : `SELECT b.id, $2, $3, $4 FROM bookings b JOIN trips t ON t.id = b.trip_id
              WHERE b.id = $1 AND $2::uuid IN (b.passenger_id, t.driver_id)`
         }
         ON CONFLICT (reporter_id, client_request_id) DO UPDATE SET client_request_id = excluded.client_request_id
         RETURNING ${REPORT_FIELDS}
       ) SELECT * FROM accepted`,
      [bookingId, actor, requestId, description],
    );
    if (!report) throw new NotFoundException("Không tìm thấy lượt đặt.");
    if (
      (enrollment ? report.enrollmentId : report.bookingId) !== bookingId ||
      report.description !== description
    ) {
      throw new ConflictException("Mã báo cáo đã được sử dụng.");
    }
    return report;
  }

  async list(first: number, before?: string): Promise<BookingIncidentReport[]> {
    if (
      !Number.isInteger(first) ||
      first < 1 ||
      first > 50 ||
      (before != null && !isUUID(before))
    ) {
      throw new BadRequestException("Tham số tải báo cáo không hợp lệ.");
    }
    return this.db.query(
      `SELECT ${ADMIN_FIELDS} FROM booking_incident_reports
       WHERE $1::uuid IS NULL OR (created_at, id) < (
         SELECT created_at, id FROM booking_incident_reports WHERE id = $1
       )
       ORDER BY created_at DESC, id DESC LIMIT $2`,
      [before ?? null, first],
    );
  }

  async saveEvidence(reportId: string, ids: string[], actor: string): Promise<number> {
    if (
      !isUUID(reportId) ||
      !ids.length ||
      ids.length > 50 ||
      ids.some((id) => !isUUID(id))
    ) {
      throw new BadRequestException("Danh sách tin nhắn không hợp lệ.");
    }
    const [row] = await this.db.query(
      `WITH owned AS (SELECT * FROM booking_incident_reports WHERE id=$1 AND assigned_admin_id=$3 AND resolved_at IS NULL FOR UPDATE), saved AS (
        INSERT INTO booking_incident_evidence
          (report_id, message_id, position, sender_id, body, sent_at, expires_at)
        SELECT report.id, msg.id, msg.position, msg.sender_id, msg.body, msg.created_at,
               statement_timestamp() + interval '720 hours'
        FROM owned report
        JOIN booking_chat_conversations chat ON chat.booking_id = report.booking_id OR chat.enrollment_id = report.enrollment_id
        JOIN booking_chat_messages msg ON msg.conversation_id = chat.id
        WHERE report.id = $1 AND msg.id = ANY($2::uuid[])
          AND msg.sender_id IS NOT NULL AND msg.created_at <= report.created_at
          AND msg.expires_at > statement_timestamp()
        ON CONFLICT (report_id, message_id) DO NOTHING
        RETURNING message_id
      ) SELECT count(*)::int AS count FROM saved`,
      [reportId, ids, actor],
    );
    return row.count;
  }

  async detail(
    reportId: string,
    messageBefore?: string,
  ): Promise<BookingIncidentReportDetail> {
    if (
      !isUUID(reportId) ||
      (messageBefore != null && !isUUID(messageBefore))
    ) {
      throw new NotFoundException("Không tìm thấy báo cáo.");
    }
    const [report]: BookingIncidentReportDetail[] = await this.db.query(
      `SELECT ${ADMIN_FIELDS}, response, internal_note AS "internalNote" FROM booking_incident_reports WHERE id = $1`,
      [reportId],
    );
    if (!report) throw new NotFoundException("Không tìm thấy báo cáo.");
    const messages = await this.evidence.list(
      report,
      report.createdAt,
      messageBefore,
    );
    const savedEvidence: BookingChatMessage[] = await this.db.query(
      `SELECT message_id AS id, position::text, sender_id AS "senderId", body,
              NULL AS milestone, sent_at AS "createdAt"
       FROM booking_incident_evidence
       WHERE report_id = $1 AND expires_at > statement_timestamp()
       ORDER BY position DESC`,
      [reportId],
    );
    return { ...report, messages, savedEvidence };
  }
}
