import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { DataSource } from "typeorm";
import { UserRole } from "../../../users/enums/user-role.enum";
import {
  TripAuditFilter,
  TripChangeAuditPage,
  RecurringBatchAuditPage,
  RecurringTemplateAuditPage,
  RecurringTemplateChangeAuditPage,
} from "../../dto/trip-change-audit.dto";
import { recurringTemplateRevision } from "../../utils/recurring-template-view";
@Injectable()
export class TripChangeAuditService {
  constructor(private readonly db: DataSource) {}
  private scope(
    role: UserRole,
    filter: TripAuditFilter,
    kind: "CHANGE" | "BATCH",
  ) {
    if (role !== UserRole.ADMIN)
      throw new ForbiddenException("Chỉ quản trị viên được xem lịch sử này.");
    const params: unknown[] = [];
    const conditions: string[] = [];
    const first = filter.first ?? 20;
    if (!Number.isInteger(first) || first < 1 || first > 50)
      throw new BadRequestException("Giới hạn phân trang không hợp lệ.");
    const add = (expression: string, value: unknown) => {
      params.push(value);
      conditions.push(`${expression}$${params.length}`);
    };
    for (const key of ["tripId", "driverId", "templateId"] as const)
      if (filter[key] && !/^[0-9a-f-]{36}$/i.test(filter[key]!))
        throw new BadRequestException("Bộ lọc không hợp lệ.");
    if (filter.driverId)
      add(kind === "CHANGE" ? "c.actor_id=" : "c.owner_id=", filter.driverId);
    if (filter.templateId)
      add(
        kind === "CHANGE"
          ? "c.before_values#>>'{recurring,templateId}'="
          : "c.template_id=",
        filter.templateId,
      );
    if (filter.tripId) {
      if (kind === "CHANGE") add("c.trip_id=", filter.tripId);
      else {
        params.push(filter.tripId);
        conditions.push(
          `c.trip_ids @> to_jsonb(ARRAY[$${params.length}::text])`,
        );
      }
    }
    if (filter.after) {
      let cursor: unknown;
      try {
        cursor = JSON.parse(Buffer.from(filter.after, "base64url").toString());
      } catch {
        throw new BadRequestException("Vị trí phân trang không hợp lệ.");
      }
      if (
        !Array.isArray(cursor) ||
        cursor.length !== 2 ||
        typeof cursor[0] !== "string" ||
        !Number.isFinite(Date.parse(cursor[0])) ||
        typeof cursor[1] !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(cursor[1])
      )
        throw new BadRequestException("Vị trí phân trang không hợp lệ.");
      params.push(cursor[0], cursor[1]);
      conditions.push(
        `(c.created_at,c.id)<($${params.length - 1}::timestamptz,$${params.length}::uuid)`,
      );
    }
    params.push(first + 1);
    return {
      where: conditions.length ? "WHERE " + conditions.join(" AND ") : "",
      params,
      limit: `$${params.length}`,
      first,
    };
  }
  private page<T extends { id: string; createdAt: Date }>(
    rows: T[],
    first: number,
  ) {
    const items = rows.slice(0, first),
      last = items.at(-1);
    return {
      items,
      hasNextPage: rows.length > first,
      endCursor: last
        ? Buffer.from(
            JSON.stringify([new Date(last.createdAt).toISOString(), last.id]),
          ).toString("base64url")
        : undefined,
    };
  }
  async changes(
    role: UserRole,
    filter: TripAuditFilter,
  ): Promise<TripChangeAuditPage> {
    const q = this.scope(role, filter, "CHANGE");
    const rows = await this.db.query(
      `SELECT c.id,c.trip_id AS "tripId",c.actor_id AS "actorId",u.full_name AS "actorName",c.created_at AS "createdAt",c.reason_code AS "reasonCode",c.explanation,c.revision,c.tolerance_minutes AS "toleranceMinutes",c.replacement_trip_id AS "replacementTripId",
   c.before_values->>'departureTime' AS "previousDepartureTime",c.after_values->>'departureTime' AS "currentDepartureTime",c.before_values->>'originalDepartureTime' AS "originalDepartureTime",
   c.before_values#>>'{recurring,templateId}' AS "templateId",c.before_values#>>'{recurring,localDate}' AS "localDate",
   jsonb_array_length(c.affected_booking_ids)::int AS "affectedBookings",
   (SELECT count(*)::int FROM jsonb_array_elements(coalesce(c.before_values->'bookings','[]'::jsonb)) b WHERE b->>'status'='CONFIRMED') AS "confirmedBookings",
   notices.inbox AS "inboxCount",notices.accepted AS "providerAcceptedCount",notices.failed AS "pushFailedCount"
   FROM trip_changes c JOIN users u ON u.id=c.actor_id
   LEFT JOIN LATERAL (SELECT count(n.id)::int AS inbox,count(*) FILTER(WHERE p.state='ACCEPTED')::int AS accepted,count(*) FILTER(WHERE p.state IN ('FAILED','EXPIRED'))::int AS failed
    FROM jsonb_array_elements_text(coalesce(c.after_values->'notificationIds','[]'::jsonb)) ids(id) JOIN notifications n ON n.id=ids.id::uuid LEFT JOIN notification_push_outbox p ON p.notification_id=n.id) notices ON true
   ${q.where} ORDER BY c.created_at DESC,c.id DESC LIMIT ${q.limit}`,
      q.params,
    );
    return this.page(
      rows.map((row) => ({
        ...row,
        previousDepartureTime: new Date(row.previousDepartureTime),
        currentDepartureTime: new Date(row.currentDepartureTime),
        originalDepartureTime: new Date(row.originalDepartureTime),
      })),
      q.first,
    );
  }
  async batches(
    role: UserRole,
    filter: TripAuditFilter,
  ): Promise<RecurringBatchAuditPage> {
    const q = this.scope(role, filter, "BATCH");
    const rows = await this.db.query(
      `SELECT c.id,c.template_id AS "templateId",c.owner_id AS "ownerId",u.full_name AS "ownerName",c.created_at AS "createdAt",c.state,c.outcomes,c.trip_ids AS "tripIds" FROM recurring_trip_attempts c JOIN users u ON u.id=c.owner_id ${q.where} ORDER BY c.created_at DESC,c.id DESC LIMIT ${q.limit}`,
      q.params,
    );
    return this.page(
      rows.map((row) => ({
        ...row,
        outcomes: row.outcomes.map((o) => ({
          ...o,
          departureTime: new Date(o.departureTime),
        })),
      })),
      q.first,
    );
  }
  async templates(
    role: UserRole,
    filter: TripAuditFilter,
  ): Promise<RecurringTemplateAuditPage> {
    const q = this.scope(
      role,
      { ...filter, templateId: undefined, tripId: undefined },
      "BATCH",
    );
    if (filter.templateId) {
      if (!/^[0-9a-f-]{36}$/i.test(filter.templateId))
        throw new BadRequestException("Mẫu lịch không hợp lệ.");
      q.params.push(filter.templateId);
      q.where +=
        (q.where ? " AND " : "WHERE ") + `c.id=$${q.params.length}::uuid`;
    }
    const rows = await this.db.query(
      `SELECT c.id,c.owner_id AS "ownerId",u.full_name AS "ownerName",c.created_at AS "createdAt",c.version,c.weekdays,c.local_time AS "localTime",c.prepared#>>'{input,origin,stopName}' AS "originName",c.prepared#>>'{input,destination,stopName}' AS "destinationName",(SELECT count(*)::int FROM recurring_trip_occurrences o WHERE o.template_id=c.id) AS "occurrenceCount" FROM recurring_trip_templates c JOIN users u ON u.id=c.owner_id ${q.where} ORDER BY c.created_at DESC,c.id DESC LIMIT ${q.limit}`,
      q.params,
    );
    return this.page(rows, q.first);
  }
  async templateChanges(
    role: UserRole,
    filter: TripAuditFilter,
  ): Promise<RecurringTemplateChangeAuditPage> {
    const q = this.scope(role, { ...filter, tripId: undefined }, "BATCH");
    if (filter.tripId)
      throw new BadRequestException(
        "Hãy lọc lịch sử sửa mẫu bằng mẫu lịch hoặc tài xế.",
      );
    const rows = await this.db.query(
      `SELECT c.id,c.template_id AS "templateId",c.owner_id AS "ownerId",
      u.full_name AS "ownerName",c.created_at AS "createdAt",c.operation,
      c.before_values AS "beforeValues",c.after_values AS "afterValues"
      FROM recurring_trip_template_changes c JOIN users u ON u.id=c.owner_id
      ${q.where} ORDER BY c.created_at DESC,c.id DESC LIMIT ${q.limit}`,
      q.params,
    );
    return this.page(
      rows.map(({ beforeValues, afterValues, ...row }) => ({
        ...row,
        before: beforeValues
          ? recurringTemplateRevision(beforeValues)
          : undefined,
        after: recurringTemplateRevision(afterValues),
      })),
      q.first,
    );
  }
}
