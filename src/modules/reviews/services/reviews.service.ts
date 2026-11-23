import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { StorageService } from "../../../core/storage/storage.service";
import { DataSource, EntityManager } from "typeorm";
import { ReviewEntryInput, ReviewOpportunity } from "../dto/review.dto";
export const PASSENGER_FEEDBACK = [
  "HELPFUL_DRIVER",
  "CLEAN_CAR",
  "COMFORTABLE_RIDE",
  "SAFE_DRIVING",
] as const;
export const DRIVER_FEEDBACK = [
  "ON_TIME",
  "POLITE",
  "CLEAN_PASSENGER",
] as const;
interface BookingRow {
  id: string;
  trip_id: string;
  passenger_id: string;
  status: string;
  boarded: boolean;
  alighted: boolean;
}
interface TripRow {
  id: string;
  driver_id: string;
  status: string;
  journey_fare_policy_version?: number | null;
}
@Injectable()
export class ReviewsService {
  constructor(private readonly db: DataSource, @Optional() private readonly storage?: StorageService) {}
  async submitPassenger(
    actor: string,
    input: ReviewEntryInput,
  ): Promise<boolean> {
    const normalized = this.normalize(input, false);
    const [reference] = await this.db.query(
      "SELECT trip_id FROM bookings WHERE id=$1",
      [input.bookingId],
    );
    if (!reference) throw new NotFoundException("Không tìm thấy đặt chỗ.");
    return this.submit(actor, reference.trip_id, [normalized], false);
  }
  async submitDriver(
    actor: string,
    tripId: string,
    inputs: ReviewEntryInput[],
  ): Promise<boolean> {
    if (
      !inputs.length ||
      inputs.length > 50 ||
      new Set(inputs.map((e) => e.bookingId)).size !== inputs.length
    )
      throw new BadRequestException("Danh sách đánh giá không hợp lệ.");
    return this.submit(
      actor,
      tripId,
      inputs.map((i) => this.normalize(i, true)),
      true,
    );
  }
  private normalize(
    i: ReviewEntryInput,
    driver: boolean,
  ): Required<ReviewEntryInput> {
    const allowed: readonly string[] = driver
      ? DRIVER_FEEDBACK
      : PASSENGER_FEEDBACK;
    if (
      !Number.isInteger(i.rating) ||
      i.rating < 1 ||
      i.rating > 5 ||
      typeof i.bookingId !== "string" ||
      (i.comment != null && typeof i.comment !== "string")
    )
      throw new BadRequestException("Vui lòng chọn từ 1 đến 5 sao.");
    const comment = i.comment?.trim() ?? "";
    if (i.rating <= 2 && !comment)
      throw new BadRequestException(
        "Vui lòng nhập lý do khi đánh giá từ 2 sao trở xuống.",
      );
    const codes = [...new Set(i.feedbackCodes ?? [])].sort();
    if (comment.length > 500 || codes.some((c) => !allowed.includes(c)))
      throw new BadRequestException("Nội dung đánh giá không hợp lệ.");
    return { ...i, comment, feedbackCodes: codes };
  }
  private eligible(
    actor: string,
    b: BookingRow,
    t: TripRow,
    driver: boolean,
  ): void {
    if (
      b.trip_id !== t.id ||
      (driver ? t.driver_id !== actor : b.passenger_id !== actor)
    )
      throw new NotFoundException("Không tìm thấy hành trình để đánh giá.");
    if (
      !b.boarded ||
      !b.alighted ||
      !(b.status === "COMPLETED" || (b.status === "CONFIRMED" && t.journey_fare_policy_version !== 2)) ||
      (driver && t.status !== "COMPLETED")
    )
      throw new ConflictException("Hành trình chưa đủ điều kiện đánh giá.");
  }
  private async submit(
    actor: string,
    tripId: string,
    entries: Required<ReviewEntryInput>[],
    driver: boolean,
  ): Promise<boolean> {
    return this.db.transaction(async (m) => {
      const [trip]: TripRow[] = await m.query(
        "SELECT id,driver_id,status,journey_fare_policy_version FROM trips WHERE id=$1 FOR UPDATE",
        [tripId],
      );
      if (!trip || (driver && trip.driver_id !== actor))
        throw new NotFoundException("Không tìm thấy chuyến đi.");
      const rows: BookingRow[] = await m.query(
        `SELECT b.id,b.trip_id,b.passenger_id,b.status,
    EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='BOARD') AS boarded,
    EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='ALIGHT') AS alighted
    FROM bookings b WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
        [entries.map((e) => e.bookingId)],
      );
      if (rows.length !== entries.length)
        throw new NotFoundException("Không tìm thấy hành trình để đánh giá.");
      for (const b of rows) this.eligible(actor, b, trip, driver);
      const reviewees = [
        ...new Set(rows.map((b) => (driver ? b.passenger_id : trip.driver_id))),
      ].sort();
      await m.query(
        "SELECT id FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",
        [reviewees],
      );
      for (const input of entries) {
        const b = rows.find((b) => b.id === input.bookingId)!;
        await this.save(m, actor, trip, b, input, driver);
      }
      const role = driver ? "AS_PASSENGER" : "AS_DRIVER",
        column = driver ? "rating_as_passenger" : "rating_as_driver";
      for (const id of reviewees)
        await m.query(
          `UPDATE users SET ${column}=(SELECT round(avg(rating)::numeric,2) FROM reviews WHERE reviewee_id=$1 AND role=$2 AND rating BETWEEN 1 AND 5) WHERE id=$1`,
          [id, role],
        );
      return true;
    });
  }
  private async save(
    m: EntityManager,
    actor: string,
    t: TripRow,
    b: BookingRow,
    input: Required<ReviewEntryInput>,
    driver: boolean,
  ): Promise<void> {
    const reviewee = driver ? b.passenger_id : t.driver_id,
      role = driver ? "AS_PASSENGER" : "AS_DRIVER";
    const [old] = await m.query(
      "SELECT * FROM reviews WHERE booking_id=$1 AND reviewer_id=$2",
      [b.id, actor],
    );
    if (old) {
      if (
        old.reviewee_id !== reviewee ||
        old.role !== role ||
        old.rating !== input.rating ||
        (old.comment ?? "") !== input.comment ||
        JSON.stringify([...(old.feedback_codes ?? [])].sort()) !==
          JSON.stringify(input.feedbackCodes)
      )
        throw new ConflictException(
          "Bạn đã gửi đánh giá khác cho hành trình này.",
        );
    } else
      await m.query(
        `INSERT INTO reviews(trip_id,booking_id,reviewer_id,reviewee_id,role,rating,feedback_codes,comment) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
        [
          t.id,
          b.id,
          actor,
          reviewee,
          role,
          input.rating,
          JSON.stringify(input.feedbackCodes),
          input.comment || null,
        ],
      );
    await m.query(
      "UPDATE review_invitations SET acknowledged_at=COALESCE(acknowledged_at,clock_timestamp()) WHERE booking_id=$1 AND recipient_id=$2",
      [b.id, actor],
    );
  }
  private async opportunities(
    actor: string,
    where: string,
    args: unknown[],
    limit?: number,
    includePassengerAvatar = false,
  ): Promise<ReviewOpportunity[]> {
    const rows = await this.db.query(
      `SELECT b.id AS "bookingId",b.trip_id AS "tripId",b.seats_booked AS seats,b.pickup_label AS "pickupLabel",b.dropoff_label AS "dropoffLabel",
   i.id AS "invitationId",CASE WHEN t.driver_id=$1 THEN 'DRIVER' ELSE 'PASSENGER' END AS role,
   CASE WHEN t.driver_id=$1 THEN p.full_name ELSE d.full_name END AS "revieweeName",
    ${includePassengerAvatar ? 'p.id AS "passengerId",p.avatar_url AS "passengerAvatar",' : ""}
    (r.id IS NOT NULL) AS "alreadyReviewed",
    CASE WHEN r.id IS NOT NULL THEN jsonb_build_object('rating',r.rating,'feedbackCodes',r.feedback_codes,'comment',r.comment) END AS "submittedReview",
    ((b.status='COMPLETED' OR (b.status='CONFIRMED' AND t.journey_fare_policy_version IS DISTINCT FROM 2)) AND EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='BOARD')
   AND EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='ALIGHT')
   AND (b.passenger_id=$1 OR t.status='COMPLETED')) AS eligible
   FROM bookings b JOIN trips t ON t.id=b.trip_id JOIN users p ON p.id=b.passenger_id JOIN users d ON d.id=t.driver_id
   LEFT JOIN review_invitations i ON i.booking_id=b.id AND i.recipient_id=$1
   LEFT JOIN reviews r ON r.booking_id=b.id AND r.reviewer_id=$1
   WHERE (b.passenger_id=$1 OR t.driver_id=$1) AND ${where} ORDER BY b.planned_pickup_time,b.id${limit ? ` LIMIT ${limit}` : ""}`,
      [actor, ...args],
    );
    const avatars = new Map<string, Promise<string | null>>();
    const storage = this.storage;
    return Promise.all(rows.map(
      async ({ eligible, passengerId, passengerAvatar, ...r }: ReviewOpportunity & {
        eligible: boolean;
        passengerId?: string;
        passengerAvatar?: string | null;
      }) => {
        let avatar: Promise<string | null> | undefined;
        if (storage && passengerId && passengerAvatar && (eligible || r.alreadyReviewed)) {
          avatar = avatars.get(passengerId);
          if (!avatar) {
            avatar = storage.isGoogleAvatar(passengerAvatar)
              ? Promise.resolve(passengerAvatar)
              : storage.getReadSasUrl(passengerAvatar, passengerId, "AVATAR").catch(() => null);
            avatars.set(passengerId, avatar);
          }
        }
        return { ...r, canReview: eligible && !r.alreadyReviewed, revieweeAvatarUrl: await avatar };
      },
    ));
  }
  async invitations(actor: string, bookingId?: string): Promise<ReviewOpportunity[]> {
    return (
      await this.opportunities(
        actor,
        `($2::uuid IS NULL OR b.id=$2::uuid) AND i.id IS NOT NULL AND i.acknowledged_at IS NULL AND (b.status='COMPLETED' OR (b.status='CONFIRMED' AND t.journey_fare_policy_version IS DISTINCT FROM 2))
        AND (b.passenger_id=$1 OR t.status='COMPLETED')
        AND EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='BOARD')
        AND EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='ALIGHT')
        AND NOT EXISTS(SELECT 1 FROM reviews r WHERE r.booking_id=b.id AND r.reviewer_id=$1)`,
        [bookingId ?? null],
        20,
      )
    )
      .filter((r) => r.canReview)
      .slice(0, 20);
  }
  async bookingState(actor: string, id: string): Promise<ReviewOpportunity> {
    const [row] = await this.opportunities(actor, "b.id=$2", [id]);
    if (!row) throw new NotFoundException("Không tìm thấy đặt chỗ.");
    return row;
  }
  async tripCandidates(
    actor: string,
    tripId: string,
  ): Promise<ReviewOpportunity[]> {
    const [owner] = await this.db.query(
      "SELECT id FROM trips WHERE id=$1 AND driver_id=$2",
      [tripId, actor],
    );
    if (!owner) throw new NotFoundException("Không tìm thấy chuyến đi.");
    return (await this.opportunities(actor, "b.trip_id=$2 AND t.driver_id=$1", [tripId], undefined, true)).filter(
      (r) => r.canReview || r.alreadyReviewed,
    );
  }
  async acknowledge(actor: string, id: string): Promise<boolean> {
    const rows = await this.db.query(
      "WITH changed AS (UPDATE review_invitations SET acknowledged_at=COALESCE(acknowledged_at,clock_timestamp()) WHERE id=$1 AND recipient_id=$2 RETURNING id) SELECT * FROM changed",
      [id, actor],
    );
    if (!rows.length)
      throw new NotFoundException("Không tìm thấy lời mời đánh giá.");
    return true;
  }
}
