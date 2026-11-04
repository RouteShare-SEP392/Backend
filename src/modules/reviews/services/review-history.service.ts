import { BadRequestException, Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";
import {
  ReviewHistoryItem,
  ReviewHistoryPage,
} from "../dto/review-history.dto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
@Injectable()
export class ReviewHistoryService {
  constructor(private readonly db: DataSource) {}
  async list(
    actor: string,
    first = 20,
    after?: string,
    bookingId?: string,
  ): Promise<ReviewHistoryPage> {
    if (
      !Number.isInteger(first) ||
      first < 1 ||
      first > 50 ||
      (bookingId != null && !UUID.test(bookingId))
    )
      throw new BadRequestException(
        "Thông tin phân trang đánh giá không hợp lệ.",
      );
    let cursor: [string, string] | undefined;
    if (after) {
      try {
        const parsed: unknown = JSON.parse(
          Buffer.from(after, "base64url").toString("utf8"),
        );
        if (
          !Array.isArray(parsed) ||
          parsed.length !== 2 ||
          typeof parsed[0] !== "string" ||
          typeof parsed[1] !== "string" ||
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(
            parsed[0],
          ) ||
          !Number.isFinite(Date.parse(parsed[0])) ||
          !UUID.test(parsed[1])
        )
          throw new Error();
        cursor = parsed as [string, string];
      } catch {
        throw new BadRequestException("Mốc phân trang đánh giá không hợp lệ.");
      }
    }
    const rows: (ReviewHistoryItem & { cursorAt: string })[] =
      await this.db.query(
        `SELECT r.id,r.booking_id AS "bookingId",r.trip_id AS "tripId",
       CASE WHEN r.role='AS_DRIVER' THEN 'PASSENGER' ELSE 'DRIVER' END AS role,
       u.full_name AS "revieweeName",r.rating,coalesce(r.feedback_codes,'[]'::jsonb) AS "feedbackCodes",r.comment,
       r.created_at AS "createdAt",b.planned_pickup_time AS "plannedPickupTime",
       b.pickup_label AS "pickupLabel",b.dropoff_label AS "dropoffLabel",b.seats_booked AS seats,
       to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt"
       FROM reviews r JOIN bookings b ON b.id=r.booking_id JOIN users u ON u.id=r.reviewee_id
       WHERE r.reviewer_id=$1 AND ($2::timestamptz IS NULL OR (r.created_at,r.id)<($2::timestamptz,$3::uuid))
       AND ($4::uuid IS NULL OR r.booking_id=$4::uuid)
       ORDER BY r.created_at DESC,r.id DESC LIMIT $5`,
        [
          actor,
          cursor?.[0] ?? null,
          cursor?.[1] ?? null,
          bookingId ?? null,
          first + 1,
        ],
      );
    const visible = rows.slice(0, first);
    const last = visible.at(-1);
    return {
      items: visible.map(({ cursorAt: _cursor, ...row }) => row),
      hasNextPage: rows.length > first,
      endCursor: last
        ? Buffer.from(JSON.stringify([last.cursorAt, last.id])).toString(
            "base64url",
          )
        : null,
    };
  }
}
