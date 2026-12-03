import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { isUUID } from "class-validator";
import { DataSource, EntityManager } from "typeorm";
import { SupportSubjectSummary } from "../dto/support-case.dto";
import { SupportIssue } from "../dto/support-catalog.dto";

const REPORTABLE_BOOKING = `(b.confirmed_at IS NOT NULL OR b.status IN ('CONFIRMED', 'COMPLETED'))
  AND b.planned_pickup_time IS NOT NULL
  AND (b.status = 'CANCELLED' OR t.status IN ('COMPLETED', 'CANCELLED', 'EXPIRED')
    OR EXISTS (SELECT 1 FROM booking_stop_events e WHERE e.booking_id = b.id AND e.event_type = 'ALIGHT'))`;
const REPORTABLE_TRIP = `t.actual_started_at IS NOT NULL AND t.status IN ('COMPLETED', 'CANCELLED')`;
const TRIP_ENDPOINTS = `
  (SELECT s.stop_address FROM trip_stops s WHERE s.trip_id = t.id AND s.stop_type = 'ORIGIN' ORDER BY s.sequence_order LIMIT 1) AS pickup,
  (SELECT s.stop_address FROM trip_stops s WHERE s.trip_id = t.id AND s.stop_type = 'DESTINATION' ORDER BY s.sequence_order DESC LIMIT 1) AS dropoff`;

@Injectable()
export class SupportCatalogService {
  constructor(private readonly db: DataSource) {}

  async recentSubjects(actor: string, role: string, manager: EntityManager = this.db.manager) {
    if (role !== 'PASSENGER' && role !== 'DRIVER') throw new BadRequestException('Vai trò không hợp lệ.');
    const rows: { id: string; departure: Date; pickup: string | null; dropoff: string | null; bookingCode: string | null }[] = role === 'PASSENGER'
      ? await manager.query(`SELECT b.id, b.planned_pickup_time AS departure, b.pickup_label AS pickup,
          b.dropoff_label AS dropoff, b.booking_code AS "bookingCode"
        FROM bookings b JOIN trips t ON t.id = b.trip_id WHERE b.passenger_id = $1 AND ${REPORTABLE_BOOKING}
        ORDER BY departure DESC, b.id DESC LIMIT 5`, [actor])
      : await manager.query(`SELECT t.id, t.departure_time AS departure, ${TRIP_ENDPOINTS}, NULL AS "bookingCode"
        FROM trips t WHERE t.driver_id = $1 AND (
          (${REPORTABLE_TRIP}) OR EXISTS (SELECT 1 FROM bookings b WHERE b.trip_id = t.id AND ${REPORTABLE_BOOKING}))
        ORDER BY departure DESC, t.id DESC LIMIT 5`, [actor]);
    return rows.map((row) => ({ ...row, departure: row.departure.toISOString() }));
  }

  async subject(
    actor: string,
    bookingId?: string,
    tripId?: string,
    manager: EntityManager = this.db.manager,
  ) {
    if (
      Boolean(bookingId) === Boolean(tripId) ||
      !isUUID(bookingId ?? tripId ?? "")
    ) {
      throw new BadRequestException(
        "Vui lòng chọn một lượt đặt hoặc chuyến đi.",
      );
    }
    const [subject] = bookingId
      ? await manager.query(
          `SELECT CASE WHEN b.passenger_id = $2 THEN 'PASSENGER' ELSE 'DRIVER' END AS audience,
            EXISTS (SELECT 1 FROM booking_stop_events e WHERE e.booking_id = b.id AND e.event_type = 'BOARD') AS boarded,
            COALESCE(b.cancellation_reason_code = 'PASSENGER_ABSENCE_REPORTED', false) AS absent,
            CASE WHEN u.is_phone_verified THEN right(u.phone, 4) END AS "phoneSuffix",
            b.planned_pickup_time AS departure, b.pickup_label AS pickup, b.dropoff_label AS dropoff,
            b.booking_code AS "bookingCode", counterpart.full_name AS "counterpartName"
           FROM bookings b JOIN trips t ON t.id = b.trip_id JOIN users u ON u.id = $2
           JOIN users counterpart ON counterpart.id = CASE WHEN b.passenger_id = $2 THEN t.driver_id ELSE b.passenger_id END
           WHERE b.id = $1 AND $2 IN (b.passenger_id, t.driver_id)
              AND ${REPORTABLE_BOOKING}`,
          [bookingId, actor],
        )
      : await manager.query(
          `SELECT 'DRIVER' AS audience, false AS boarded, false AS absent,
             CASE WHEN u.is_phone_verified THEN right(u.phone, 4) END AS "phoneSuffix",
             t.departure_time AS departure,
              ${TRIP_ENDPOINTS}
           FROM trips t JOIN users u ON u.id = t.driver_id
            WHERE t.id = $1 AND t.driver_id = $2 AND ${REPORTABLE_TRIP}`,
          [tripId, actor],
        );
    if (!subject)
      throw new NotFoundException(
        "Không tìm thấy chuyến hoặc lượt đặt đủ điều kiện báo cáo.",
      );
    return subject as Omit<SupportSubjectSummary, "role" | "departure"> & {
      departure: Date;
      audience: string;
      boarded: boolean;
      absent: boolean;
      phoneSuffix: string | null;
      bookingCode?: string | null;
      counterpartName?: string | null;
    };
  }

  async list(
    actor: string,
    bookingId?: string,
    tripId?: string,
    manager: EntityManager = this.db.manager,
  ) {
    const subject = await this.subject(actor, bookingId, tripId, manager);
    const issues: SupportIssue[] = await manager.query(
      `SELECT i.key, i.label, i.prompt, i.answer_required AS "answerRequired",
         t.key AS "topicKey", t.label AS "topicLabel", i.priority, c.id AS "openCaseId"
       FROM support_issues i JOIN support_topics t ON t.key = i.topic_key
       LEFT JOIN support_cases c ON c.original_issue_key = i.key AND c.reporter_id = $5
         AND c.status <> 'RESOLVED'
         AND c.booking_id IS NOT DISTINCT FROM $6 AND c.trip_id IS NOT DISTINCT FROM $7
       WHERE i.enabled AND t.enabled AND i.audience IN ('BOTH', $1)
         AND (NOT $2 OR (i.trip_wide AND t.key = 'safety'))
         AND (i.booking_requirement = 'CONFIRMED_HISTORY'
           OR (i.booking_requirement = 'BOARD' AND $3)
           OR (i.booking_requirement = 'ABSENCE' AND $4))
       ORDER BY t.sort_order, t.key, i.sort_order, i.key`,
      [
        subject.audience,
        Boolean(tripId),
        subject.boarded,
        subject.absent,
        actor,
        bookingId ?? null,
        tripId ?? null,
      ],
    );
    const { departure, pickup, dropoff, audience, phoneSuffix } = subject;
    return {
      phoneSuffix,
      bookingCode: subject.bookingCode ?? null,
      counterpartName: subject.counterpartName ?? null,
      issues,
      subject: {
        departure: departure.toISOString(),
        pickup,
        dropoff,
        role: audience,
      },
    };
  }
}
