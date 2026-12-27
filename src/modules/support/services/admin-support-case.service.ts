import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { isUUID } from "class-validator";
import { randomUUID } from "node:crypto";
import { DataSource } from "typeorm";
import { ChatReportEvidenceReader } from "../../chat/services/chat-report-evidence.reader";
import { NotificationDeliveryService } from "../../notifications/services/notification-delivery.service";
import { AdminSupportCase } from "../dto/support-case.dto";
import { readCaseTimeline } from "./case-timeline";
import { CASE_FIELDS, SupportCaseService } from "./support-case.service";
import { catalog } from "../../conduct/services/rules";
import { conductReportGuidance } from "../../conduct/conduct-report-guidance";

@Injectable()
export class AdminSupportCaseService {
  constructor(
    private readonly db: DataSource,
    private readonly delivery: NotificationDeliveryService,
    private readonly evidence: ChatReportEvidenceReader,
    private readonly cases: SupportCaseService,
  ) {}

  async admins() {
    return this.db.query(
      `SELECT id, full_name AS name FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' ORDER BY full_name, id`,
    );
  }

  async list(
    first: number,
    after?: string,
    status?: string,
    priority?: number,
    issue?: string,
    assignee?: string,
  ) {
    if (
      first < 1 ||
      first > 50 ||
      [after, assignee].some((id) => id != null && !isUUID(id)) ||
      (status && !["QUEUED", "ASSIGNED", "RESOLVED"].includes(status))
    ) {
      throw new BadRequestException("Bộ lọc yêu cầu hỗ trợ không hợp lệ.");
    }
    return this.db.query(
      `SELECT ${CASE_FIELDS} FROM support_cases
       WHERE ($2::text IS NULL AND status <> 'RESOLVED' OR status = $2)
         AND ($3::int IS NULL OR priority = $3)
         AND ($4::text IS NULL OR handling_issue_key = $4)
         AND ($5::uuid IS NULL OR assigned_admin_id = $5)
         AND ($6::uuid IS NULL OR (-priority, queued_at, id) > (
           SELECT -priority, queued_at, id FROM support_cases WHERE id = $6
         ))
       ORDER BY priority DESC, queued_at, id LIMIT $1`,
      [
        first,
        status ?? null,
        priority ?? null,
        issue ?? null,
        assignee ?? null,
        after ?? null,
      ],
    );
  }

  async detail(actor: string, id: string) {
    this.assertId(id);
    return this.db.transaction("REPEATABLE READ", async (manager) => {
      const [found]: AdminSupportCase[] = await manager.query(
        `SELECT ${CASE_FIELDS} FROM support_cases WHERE id = $1`,
        [id],
      );
      if (!found) throw new NotFoundException("Không tìm thấy yêu cầu hỗ trợ.");
      const history = await manager.query(
        `SELECT kind, actor_id AS "actorId", response, internal_note AS "internalNote",
          related_case_id AS "relatedCaseId", created_at AS "createdAt"
         FROM support_case_events WHERE case_id = $1 ORDER BY id DESC LIMIT 200`,
        [id],
      );
      const [contact] = await manager.query(
        `SELECT full_name AS name, CASE WHEN $2::boolean AND is_phone_verified THEN phone END AS phone
         FROM users WHERE id = $1`,
        [found.reporterId, found.assignedAdminId === actor],
      );
      const [fare] = found.bookingId
        ? await manager.query(
            `SELECT b.trip_id AS "subjectTripId", b.status AS "bookingStatus", b.booking_code AS "bookingCode",
          CASE WHEN b.fare_status = 'FINALIZED' THEN b.total_amount::text END AS "finalizedFare",
          b.receipt_confirmed_at AS "receiptConfirmedAt", u.full_name AS "conductSubjectName",
          u.id AS "conductSubjectId", u.status AS "conductSubjectStatus"
          FROM bookings b JOIN trips t ON t.id = b.trip_id
          JOIN users u ON u.id = CASE WHEN b.passenger_id = $2 THEN t.driver_id ELSE b.passenger_id END
          WHERE b.id = $1`,
            [found.bookingId, found.reporterId],
          )
        : [];
      const journeyEvents = found.bookingId
        ? await manager.query(
            `SELECT event_type AS kind, occurred_at AS "occurredAt" FROM booking_stop_events
         WHERE booking_id = $1 ORDER BY occurred_at LIMIT 50`,
            [found.bookingId],
          )
        : await manager.query(
            `SELECT 'TRIP_STARTED' AS kind, actual_started_at AS "occurredAt" FROM trips
         WHERE id = $1 AND actual_started_at IS NOT NULL
         UNION ALL SELECT 'TRIP_COMPLETED', actual_completed_at FROM trips WHERE id = $1 AND actual_completed_at IS NOT NULL`,
            [found.tripId],
          );
      const related = await manager.query(
        `SELECT c.id FROM support_cases c LEFT JOIN bookings b ON b.id = c.booking_id
         WHERE c.id <> $1 AND (c.booking_id = $2 OR ($3::uuid IS NOT NULL AND COALESCE(c.trip_id, b.trip_id) = $3)
           OR c.trip_id = (SELECT trip_id FROM bookings WHERE id = $2)) ORDER BY c.created_at DESC LIMIT 50`,
        [id, found.bookingId, found.tripId],
      );
      const messages = found.bookingId
        ? await this.evidence.list(
            { bookingId: found.bookingId, enrollmentId: null },
            found.createdAt,
          )
        : [];
      const savedEvidence = await manager.query(
        `SELECT message_id AS id, sender_id AS "senderId", body, sent_at AS "createdAt"
         FROM support_case_evidence WHERE case_id = $1 AND expires_at > statement_timestamp()
         ORDER BY sent_at DESC, message_id LIMIT 100`,
        [id],
      );
      const relatedBookings = found.tripId
        ? await manager.query(
            `SELECT b.id, u.full_name AS "passengerName", b.pickup_label AS pickup, b.dropoff_label AS dropoff,
           b.planned_pickup_time AS "plannedPickupAt"
         FROM bookings b JOIN users u ON u.id = b.passenger_id
         WHERE b.trip_id = $1 AND b.confirmed_at IS NOT NULL
         ORDER BY b.planned_pickup_time, b.id LIMIT 50`,
            [found.tripId],
          )
        : [];
      const [conductDecision] = await manager.query(`SELECT d.id,d.code,d.title,d.delta,
        EXISTS (SELECT 1 FROM conduct_decisions r WHERE r.reverses = d.id) AS reversed
        FROM conduct_decisions d WHERE d.support_case_id = $1`, [id]);
      return {
        ...found,
        conductDecision: conductDecision ?? null,
        conductSubjectId: fare?.conductSubjectId ?? null,
        conductSubjectName: fare?.conductSubjectName ?? null,
        conductSubjectStatus: fare?.conductSubjectStatus ?? null,
        conductGuidance: conductReportGuidance(found.handlingIssueKey, found.subject.role, found.bookingId, (await catalog(manager)).flatMap(t => t.rules)),
        ...(found.assignedAdminId === actor
          ? await this.cases.photoLinks(manager, id, actor, true)
          : { photoUrls: [], photoLinksUnavailable: false }),
        history,
        journeyEvents,
        timeline: await readCaseTimeline(manager, found),
        messages,
        savedEvidence,
        callbackPhone: contact?.phone ?? null,
        reporterName: contact?.name ?? null,
        subjectTripId: found.tripId ?? fare?.subjectTripId ?? null,
        bookingStatus: fare?.bookingStatus ?? null,
        bookingCode: fare?.bookingCode ?? null,
        relatedBookings,
        finalizedFare: fare?.finalizedFare ?? null,
        receiptConfirmedAt: fare?.receiptConfirmedAt ?? null,
        relatedCaseIds: related.map((row: { id: string }) => row.id),
      };
    });
  }

  async saveEvidence(actor: string, id: string, messageId: string) {
    this.assertId(id);
    if (!isUUID(messageId))
      throw new BadRequestException("Tin nhắn không hợp lệ.");
    return this.db.transaction(async (manager) => {
      const [found] = await manager.query(
        `SELECT id FROM support_cases WHERE id = $1 AND assigned_admin_id = $2 AND status = 'ASSIGNED'
         AND booking_id IS NOT NULL FOR UPDATE`,
        [id, actor],
      );
      if (!found)
        throw new ConflictException(
          "Yêu cầu không còn thuộc quyền xử lý của bạn.",
        );
      const [stored] = await manager.query(
        `WITH saved AS (
          INSERT INTO support_case_evidence (case_id, message_id, body, sender_id, sent_at, expires_at)
          SELECT c.id, m.id, m.body, m.sender_id, m.created_at, statement_timestamp() + interval '720 hours'
          FROM support_cases c JOIN booking_chat_conversations chat ON chat.booking_id = c.booking_id
          JOIN booking_chat_messages m ON m.conversation_id = chat.id
          WHERE c.id = $1 AND m.id = $2 AND m.sender_id IS NOT NULL AND m.created_at <= c.created_at
            AND m.expires_at > statement_timestamp()
          ON CONFLICT (case_id, message_id) DO NOTHING RETURNING message_id
        ) SELECT message_id FROM saved UNION ALL
          SELECT message_id FROM support_case_evidence WHERE case_id = $1 AND message_id = $2
            AND expires_at > statement_timestamp() LIMIT 1`,
        [id, messageId],
      );
      if (!stored) throw new NotFoundException("Tin nhắn không còn khả dụng.");
      return true;
    });
  }

  async claim(actor: string, id: string) {
    this.assertId(id);
    return this.db.transaction(async (manager) => {
      const [found]: AdminSupportCase[] = await manager.query(
        `WITH claimed AS (
          UPDATE support_cases SET status = 'ASSIGNED', assigned_admin_id = $2
          WHERE id = $1 AND status = 'QUEUED' RETURNING *
        ) SELECT ${CASE_FIELDS} FROM claimed`,
        [id, actor],
      );
      if (!found)
        throw new ConflictException("Yêu cầu đã được nhận hoặc đã có kết quả.");
      await manager.query(
        "INSERT INTO support_case_events (case_id, actor_id, kind) VALUES ($1, $2, 'CLAIMED')",
        [id, actor],
      );
      return found;
    });
  }

  async publish(
    actor: string,
    id: string,
    response: string,
    internalNote?: string,
  ) {
    this.assertId(id);
    const publicText = response.trim();
    const note = internalNote?.trim() || null;
    if (
      !publicText ||
      publicText.length > 2000 ||
      (note?.length ?? 0) > 2000 ||
      publicText.includes("\0") ||
      note?.includes("\0")
    ) {
      throw new BadRequestException("Vui lòng nhập phản hồi hợp lệ.");
    }
    const { found, notifications } = await this.db.transaction(
      async (manager) => {
        const [found]: AdminSupportCase[] = await manager.query(
          `WITH resolved AS (
          UPDATE support_cases SET status = 'RESOLVED'
          WHERE id = $1 AND assigned_admin_id = $2 AND status = 'ASSIGNED' RETURNING *
        ) SELECT ${CASE_FIELDS} FROM resolved`,
          [id, actor],
        );
        if (!found)
          throw new ConflictException(
            "Yêu cầu không còn thuộc quyền xử lý của bạn.",
          );
        await manager.query(
          `INSERT INTO support_case_events (case_id, actor_id, kind, response, internal_note)
         VALUES ($1, $2, 'RESOLVED', $3, $4)`,
          [id, actor, publicText, note],
        );
        const notifications = await this.delivery.persist(manager, {
          eventId: randomUUID(),
          supportCaseId: id,
          aggregateVersion: 1,
          type: "POST_TRIP_SUPPORT_RESOLVED",
          messages: [
            {
              recipientId: found.reporterId,
              title: "Yêu cầu hỗ trợ đã có kết quả",
              body: "Mở yêu cầu hỗ trợ để xem phản hồi.",
            },
          ],
        });
        return { found, notifications };
      },
    );
    await this.delivery.enqueueCreated(notifications).catch(() => {
      // The persisted push outbox is retried by the notification worker.
    });
    return found;
  }

  async requeue(actor: string, id: string, reason: string) {
    this.assertId(id);
    const note = reason.trim();
    if (!note || note.length > 2000 || note.includes("\0")) {
      throw new BadRequestException(
        "Vui lòng nhập lý do đưa hồ sơ về hàng đợi.",
      );
    }
    return this.db.transaction(async (manager) => {
      const [found]: AdminSupportCase[] = await manager.query(
        `WITH changed AS (
          UPDATE support_cases c SET status = 'QUEUED', assigned_admin_id = NULL, queued_at = statement_timestamp()
          WHERE c.id = $1 AND c.status = 'ASSIGNED'
            AND NOT EXISTS (
              SELECT 1 FROM users u WHERE u.id = c.assigned_admin_id AND u.role = 'ADMIN' AND u.status = 'ACTIVE'
            )
          RETURNING c.*
        ) SELECT ${CASE_FIELDS} FROM changed`,
        [id],
      );
      if (!found)
        throw new ConflictException(
          "Hồ sơ vẫn có người phụ trách hoặc đã đổi trạng thái.",
        );
      await manager.query(
        "INSERT INTO support_case_events (case_id, actor_id, kind, internal_note) VALUES ($1,$2,'REQUEUED',$3)",
        [id, actor, note],
      );
      return found;
    });
  }

  async reassign(actor: string, id: string, adminId: string) {
    this.assertId(id);
    if (!isUUID(adminId) || actor === adminId)
      throw new BadRequestException("Vui lòng chọn quản trị viên khác.");
    return this.db.transaction(async (manager) => {
      const [found]: AdminSupportCase[] = await manager.query(
        `WITH changed AS (
          UPDATE support_cases SET assigned_admin_id = $3
          WHERE id = $1 AND assigned_admin_id = $2 AND status = 'ASSIGNED'
            AND EXISTS (SELECT 1 FROM users WHERE id = $3 AND role = 'ADMIN' AND status = 'ACTIVE')
          RETURNING *
        ) SELECT ${CASE_FIELDS} FROM changed`,
        [id, actor, adminId],
      );
      if (!found)
        throw new ConflictException(
          "Không thể chuyển yêu cầu cho quản trị viên này.",
        );
      await manager.query(
        `INSERT INTO support_case_events (case_id, actor_id, kind, internal_note)
         VALUES ($1, $2, 'REASSIGNED', $3)`,
        [id, actor, adminId],
      );
      return found;
    });
  }

  async reclassify(actor: string, id: string, issue: string, reason: string) {
    this.assertId(id);
    const note = reason.trim();
    if (!note || note.length > 2000 || note.includes("\0")) {
      throw new BadRequestException("Vui lòng nhập lý do đổi loại vấn đề.");
    }
    return this.db.transaction(async (manager) => {
      const [found]: AdminSupportCase[] = await manager.query(
        `WITH changed AS (
          UPDATE support_cases c SET handling_issue_key = i.key, priority = i.priority
          FROM support_issues i JOIN support_topics t ON t.key = i.topic_key
          WHERE c.id = $1 AND c.assigned_admin_id = $2 AND c.status = 'ASSIGNED'
            AND i.key = $3 AND i.enabled AND t.enabled
            AND (c.trip_id IS NULL OR (i.trip_wide AND t.key = 'safety'))
          RETURNING c.*
        ) SELECT ${CASE_FIELDS} FROM changed`,
        [id, actor, issue],
      );
      if (!found)
        throw new ConflictException(
          "Không thể đổi loại vấn đề cho yêu cầu này.",
        );
      await manager.query(
        `INSERT INTO support_case_events (case_id, actor_id, kind, internal_note)
         VALUES ($1, $2, 'RECLASSIFIED', $3)`,
        [id, actor, `${issue}: ${note}`],
      );
      await manager.query(
        `INSERT INTO support_case_events (case_id, actor_id, kind, related_case_id)
         SELECT $1, $2, 'LINKED', c.id FROM support_cases c
         WHERE c.id <> $1 AND c.status <> 'RESOLVED' AND c.handling_issue_key = $3
           AND c.booking_id IS NOT DISTINCT FROM $4 AND c.trip_id IS NOT DISTINCT FROM $5
           AND NOT EXISTS (
             SELECT 1 FROM support_case_events e WHERE e.case_id = $1 AND e.kind = 'LINKED' AND e.related_case_id = c.id
           )`,
        [id, actor, issue, found.bookingId, found.tripId],
      );
      return found;
    });
  }

  private assertId(id: string) {
    if (!isUUID(id))
      throw new NotFoundException("Không tìm thấy yêu cầu hỗ trợ.");
  }
}
