import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { isUUID } from "class-validator";
import { DataSource, EntityManager } from "typeorm";
import { StorageService } from "../../../core/storage/storage.service";
import {
  AdminSupportCase,
  SubmitSupportCaseInput,
} from "../dto/support-case.dto";
import { SupportCatalogService } from "./support-catalog.service";

export const CASE_FIELDS = `id, booking_id AS "bookingId", trip_id AS "tripId", issue_label AS "issueLabel",
  prompt, answer, status, created_at AS "createdAt", reporter_id AS "reporterId",
  assigned_admin_id AS "assignedAdminId", handling_issue_key AS "handlingIssueKey", priority,
  original_issue_key AS "originalIssueKey", '[]'::json AS responses,
  COALESCE(
    (SELECT json_build_object('departure', b.planned_pickup_time, 'pickup', b.pickup_label,
       'dropoff', b.dropoff_label, 'role', CASE WHEN b.passenger_id = reporter_id THEN 'PASSENGER' ELSE 'DRIVER' END)
     FROM bookings b WHERE b.id = booking_id),
    (SELECT json_build_object('departure', t.departure_time,
       'pickup', (SELECT s.stop_address FROM trip_stops s WHERE s.trip_id = t.id AND s.stop_type = 'ORIGIN' ORDER BY s.sequence_order LIMIT 1),
       'dropoff', (SELECT s.stop_address FROM trip_stops s WHERE s.trip_id = t.id AND s.stop_type = 'DESTINATION' ORDER BY s.sequence_order DESC LIMIT 1),
       'role', 'DRIVER')
     FROM trips t WHERE t.id = trip_id)
  ) AS subject`;

type StoredCase = AdminSupportCase & { originalIssueKey: string };

@Injectable()
export class SupportCaseService {
  constructor(
    private readonly db: DataSource,
    private readonly catalog: SupportCatalogService,
    private readonly storage: StorageService,
  ) {}

  async submit(actor: string, input: SubmitSupportCaseInput) {
    const answer = this.text(input.answer, false);
    const { bookingId, tripId, issueKey, clientRequestId } = input;
    const photoKeys = (input.photoKeys ?? []).map((key) =>
      this.storage.normalizeOwnedKey(key, actor, "SUPPORT_PHOTO"),
    );
    if (photoKeys.length > 3 || new Set(photoKeys).size !== photoKeys.length) {
      throw new BadRequestException("Chỉ gửi tối đa 3 ảnh khác nhau.");
    }
    if (!isUUID(clientRequestId) || !/^[a-z0-9_]{1,80}$/.test(issueKey)) {
      throw new BadRequestException("Yêu cầu hỗ trợ không hợp lệ.");
    }
    return this.db.transaction(async (manager) => {
      await this.lockReporter(manager, actor);
      const [previous]: Array<
        StoredCase & { requestAnswer: string; requestPhotoKeys: string[] }
      > = await manager.query(
        `WITH matched AS (
          SELECT c.*, c.answer AS request_answer, c.photo_keys AS request_photo_keys FROM support_cases c WHERE c.reporter_id = $1 AND c.client_request_id = $2
          UNION ALL
          SELECT c.*, r.answer AS request_answer, '{}'::text[] AS request_photo_keys FROM support_case_request_aliases r JOIN support_cases c ON c.id = r.case_id
          WHERE r.reporter_id = $1 AND r.client_request_id = $2
        ) SELECT ${CASE_FIELDS}, request_answer AS "requestAnswer", request_photo_keys AS "requestPhotoKeys" FROM matched`,
        [actor, clientRequestId],
      );
      if (previous) {
        if (
          previous.bookingId !== (bookingId ?? null) ||
          previous.tripId !== (tripId ?? null) ||
          previous.originalIssueKey !== issueKey ||
          previous.requestAnswer !== answer ||
          JSON.stringify(previous.requestPhotoKeys) !==
            JSON.stringify(photoKeys)
        ) {
          throw new ConflictException("Mã yêu cầu đã được sử dụng.");
        }
        return previous;
      }
      const { issues } = await this.catalog.list(
        actor,
        bookingId,
        tripId,
        manager,
      );
      const matching = await this.findOpen(
        manager,
        actor,
        bookingId ?? null,
        tripId ?? null,
        issueKey,
      );
      if (matching) {
        if (photoKeys.length) {
          throw new ConflictException(
            "Đã có yêu cầu đang mở cho sự cố này. Ảnh chưa được gửi.",
          );
        }
        await manager.query(
          `INSERT INTO support_case_request_aliases (reporter_id, client_request_id, case_id, answer)
           VALUES ($1,$2,$3,$4)`,
          [actor, clientRequestId, matching.id, answer],
        );
        return matching;
      }
      const issue = issues.find((candidate) => candidate.key === issueKey);
      if (!issue || (issue.answerRequired && !answer)) {
        throw new BadRequestException(
          "Vui lòng chọn vấn đề và điền thông tin cần thiết.",
        );
      }
      await Promise.all(
        photoKeys.map((key) => this.storage.validateSupportPhoto(key, actor)),
      );
      const [created]: StoredCase[] = await manager.query(
        `INSERT INTO support_cases
           (reporter_id, client_request_id, booking_id, trip_id, original_issue_key, handling_issue_key,
            issue_label, prompt, answer, priority, photo_keys)
         VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10)
         RETURNING ${CASE_FIELDS}`,
        [
          actor,
          clientRequestId,
          bookingId ?? null,
          tripId ?? null,
          issueKey,
          issue.label,
          issue.prompt,
          answer,
          issue.priority,
          photoKeys,
        ],
      );
      return created;
    });
  }

  async detail(actor: string, id: string) {
    const found = await this.get(this.db.manager, id, actor);
    found.responses = await this.db.query(
      `SELECT response, created_at AS "createdAt" FROM support_case_events
       WHERE case_id = $1 AND kind = 'RESOLVED' ORDER BY id DESC`,
      [id],
    );
    return {
      ...found,
      photoUrls: await this.photoUrls(this.db.manager, id, actor),
    };
  }

  async photoUrls(
    manager: EntityManager,
    id: string,
    actor: string,
    assignedAdmin = false,
  ) {
    return (await this.photoLinks(manager, id, actor, assignedAdmin)).photoUrls;
  }

  async photoLinks(manager: EntityManager, id: string, actor: string, assignedAdmin: boolean) {
    const [row]: { photoKeys: string[]; reporterId: string }[] =
      await manager.query(
        `SELECT photo_keys AS "photoKeys", reporter_id AS "reporterId" FROM support_cases
       WHERE id = $1 AND CASE WHEN $3::boolean THEN assigned_admin_id = $2 ELSE reporter_id = $2 END`,
        [id, actor, assignedAdmin],
      );
    const results = await Promise.allSettled(
      (row?.photoKeys ?? []).map((key) =>
        this.storage.getReadSasUrl(key, row.reporterId, "SUPPORT_PHOTO"),
      ),
    );
    return {
      photoUrls: results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []),
      photoLinksUnavailable: results.some((result) => result.status === 'rejected'),
    };
  }

  async list(actor: string, first: number, before?: string) {
    if (first < 1 || first > 50 || (before != null && !isUUID(before))) {
      throw new BadRequestException("Tham số tải yêu cầu không hợp lệ.");
    }
    return this.db.query(
      `SELECT ${CASE_FIELDS} FROM support_cases WHERE reporter_id = $1
       AND ($2::uuid IS NULL OR (created_at, id) < (
         SELECT created_at, id FROM support_cases WHERE id = $2 AND reporter_id = $1
       )) ORDER BY created_at DESC, id DESC LIMIT $3`,
      [actor, before ?? null, first],
    );
  }

  async reopen(actor: string, id: string, reason: string) {
    const note = this.text(reason, true);
    return this.db.transaction(async (manager) => {
      await this.lockReporter(manager, actor);
      const found = await this.get(manager, id, actor, true);
      if (found.status !== "RESOLVED") return found;
      const matching = await this.findOpen(
        manager,
        actor,
        found.bookingId,
        found.tripId,
        found.originalIssueKey,
      );
      if (matching) return matching;
      await manager.query(
        `UPDATE support_cases SET status = 'QUEUED', assigned_admin_id = NULL,
          queued_at = statement_timestamp() WHERE id = $1`,
        [id],
      );
      await manager.query(
        `INSERT INTO support_case_events (case_id, actor_id, kind, internal_note)
         VALUES ($1, $2, 'REOPENED', $3)`,
        [id, actor, note],
      );
      return this.get(manager, id, actor);
    });
  }

  private async get(
    manager: EntityManager,
    id: string,
    actor: string,
    lock = false,
  ): Promise<StoredCase> {
    if (!isUUID(id))
      throw new NotFoundException("Không tìm thấy yêu cầu hỗ trợ.");
    const [found]: StoredCase[] = await manager.query(
      `SELECT ${CASE_FIELDS} FROM support_cases WHERE id = $1 AND reporter_id = $2${lock ? " FOR UPDATE" : ""}`,
      [id, actor],
    );
    if (!found) throw new NotFoundException("Không tìm thấy yêu cầu hỗ trợ.");
    return found;
  }

  private async findOpen(
    manager: EntityManager,
    actor: string,
    bookingId: string | null,
    tripId: string | null,
    issueKey: string,
  ) {
    const [found]: StoredCase[] = await manager.query(
      `SELECT ${CASE_FIELDS} FROM support_cases WHERE reporter_id = $1
       AND booking_id IS NOT DISTINCT FROM $2 AND trip_id IS NOT DISTINCT FROM $3
       AND original_issue_key = $4 AND status <> 'RESOLVED' FOR UPDATE`,
      [actor, bookingId, tripId, issueKey],
    );
    return found;
  }

  private async lockReporter(manager: EntityManager, actor: string) {
    await manager.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`support:${actor}`],
    );
  }

  private text(value: string, required: boolean) {
    const text = value.trim();
    if ((required && !text) || text.length > 2000 || text.includes("\0")) {
      throw new BadRequestException("Nội dung yêu cầu không hợp lệ.");
    }
    return text;
  }
}
