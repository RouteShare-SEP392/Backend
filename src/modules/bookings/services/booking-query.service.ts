import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { isUUID } from 'class-validator';
import { DataSource } from "typeorm";
import { StorageService } from "../../../core/storage/storage.service";
import {
  BookingDto,
  BookingPage,
  TripPendingBookingCount,
} from "../dto/booking.dto";
import { BookingListScope } from "../enums/booking-list-scope.enum";

const FIELDS = `CASE WHEN b.fare_status='FINALIZED' AND b.status='COMPLETED' AND b.total_amount>0 THEN b.pickup_surcharge_vnd ELSE 0 END AS "pickupSurchargeVnd",CASE WHEN b.fare_status<>'FINALIZED' THEN 'UNFINALIZED' WHEN b.no_payment_reason IS NOT NULL OR b.total_amount=0 THEN 'NOT_REQUIRED' WHEN b.receipt_confirmed_at IS NOT NULL THEN 'RECEIVED' ELSE 'UNCONFIRMED' END AS "collectionState",
 b.receipt_confirmed_at AS "receiptConfirmedAt",b.receipt_method AS "receiptMethod",b.no_payment_reason AS "exemptionReason",coalesce(t.journey_fare_policy_version,0)=2 AS "supportsDropoffSettlement",
 (SELECT amount_vnd::text FROM booking_wallet_holds h WHERE h.booking_id=b.id AND h.released_at IS NULL AND h.settled_at IS NULL) AS "walletHeldVnd",
 (SELECT amount_vnd::text FROM booking_wallet_holds h WHERE h.booking_id=b.id) AS "walletOriginalHoldVnd",
 coalesce(
   (SELECT released_vnd::text FROM booking_wallet_settlements s WHERE s.booking_id=b.id),
   (SELECT j.available_delta_vnd::text FROM booking_wallet_holds h JOIN driver_wallet_journal j
     ON j.driver_id=h.owner_id AND j.operation_id='booking-release:' || b.id::text
     WHERE h.booking_id=b.id AND j.booking_id=b.id)
 ) AS "walletReleasedVnd",
 b.fare_status AS "fareStatus",b.total_amount AS "totalAmount",b.cancellation_reason_code AS "cancellationReasonCode",
 b.cancellation_explanation AS "cancellationExplanation",
 b.base_amount AS "baseAmount", b.discount_percent AS "discountPercent", b.discount_amount AS "discountAmount",
 (SELECT occurred_at FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='BOARD') AS "boardedAt",
 (SELECT occurred_at FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='ALIGHT') AS "alightedAt",b.id,b.booking_code AS "bookingCode",b.trip_id AS "tripId",b.status,
 EXISTS(SELECT 1 FROM recurring_trip_occurrences o WHERE o.current_trip_id=b.trip_id
   UNION ALL SELECT 1 FROM recurring_trip_enrollment_occurrences e WHERE e.booking_id=b.id
   UNION ALL SELECT 1 FROM trip_changes c WHERE c.trip_id=b.trip_id
   AND c.before_values#>>'{recurring,templateId}' IS NOT NULL) AS "isRecurringTrip",
  b.seats_booked AS "seatsBooked",b.estimated_total_amount AS "estimatedTotalAmount",
  b.planned_pickup_time AS "plannedPickupTime",b.original_accepted_pickup_time AS "originalAcceptedPickupTime",t.replacement_trip_id AS "replacementTripId",b.planned_dropoff_time AS "plannedDropoffTime",
  b.pickup_label AS "pickupLabel",b.dropoff_label AS "dropoffLabel",
        b.pickup_meeting_label AS "pickupMeetingLabel",b.dropoff_meeting_label AS "dropoffMeetingLabel",
  b.expires_at AS "expiresAt",b.requested_at AS "requestedAt",b.confirmed_at AS "confirmedAt",
  b.rejection_reason_code AS "rejectionReasonCode",
  b.driver_rejection_explanation AS "driverRejectionExplanation",
  u.full_name AS "passengerDisplayName",
  t.driver_id AS "driverId",
  d.avatar_url AS "storedDriverAvatar",
  d.full_name AS "driverDisplayName",
  concat_ws(' ',v.make,v.model) AS "vehicleLabel",v.plate_number AS "vehiclePlate",
  v.photo_url AS "storedVehiclePhoto",
  v.vehicle_type AS "vehicleType",
  ST_Y(b.pickup_location) AS "pickupLatitude",ST_X(b.pickup_location) AS "pickupLongitude",
  ST_Y(b.dropoff_location) AS "dropoffLatitude",ST_X(b.dropoff_location) AS "dropoffLongitude"`;

function parseCursor(after?: string): [string, string] | null {
  if (!after) return null;
  try {
    const decoded = JSON.parse(Buffer.from(after, "base64url").toString());
    if (
      !Array.isArray(decoded) ||
      decoded.length !== 2 ||
      !Number.isFinite(Date.parse(decoded[0])) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        decoded[1],
      )
    )
      throw new Error();
    return decoded as [string, string];
  } catch {
    throw new BadRequestException("Vị trí phân trang không hợp lệ.");
  }
}

function actorFields(actorParameter: string): string {
  return `${FIELDS},
    CASE WHEN t.driver_id=${actorParameter} THEN coalesce(
      (SELECT platform_credit_vnd::numeric FROM booking_wallet_settlements s WHERE s.booking_id=b.id),
      b.platform_fee)
      WHEN b.passenger_id=${actorParameter} THEN b.platform_fee END AS "platformFee",
    CASE WHEN t.driver_id=${actorParameter}
      AND b.status IN ('PENDING','CONFIRMED')
      AND b.estimated_fare_details->>'platformFee' IS NOT NULL
      THEN (b.estimated_total_amount - CASE WHEN t.wallet_fee_collection_enabled OR
        EXISTS (SELECT 1 FROM booking_wallet_holds h WHERE h.booking_id=b.id AND h.released_at IS NULL AND h.settled_at IS NULL)
        THEN round((b.estimated_fare_details->>'platformFee')::numeric, -2)
        ELSE (b.estimated_fare_details->>'platformFee')::numeric END)::text
    END AS "estimatedDriverNetVnd",
    CASE WHEN t.driver_id=${actorParameter} AND b.fare_status='FINALIZED' THEN coalesce(
      (SELECT s.driver_credit_vnd::text FROM booking_wallet_settlements s WHERE s.booking_id=b.id),
      (SELECT (b.total_amount - f.due_vnd)::text FROM driver_wallet_fee_receivables f WHERE f.booking_id=b.id),
      CASE WHEN t.wallet_fee_collection_enabled AND b.platform_fee IS NOT NULL
        AND b.driver_earnings IS NOT NULL AND b.total_amount IS NOT NULL
        THEN (b.total_amount - round(b.platform_fee,-2))::text
        ELSE b.driver_earnings::text END
    ) END AS "driverNetAfterFeesVnd",
    t.platform_fee_percent_snapshot::text AS "farePlatformFeePercent",
    CASE WHEN t.driver_id=${actorParameter} THEN b.discount_source END AS "discountSource",
    CASE WHEN (t.driver_id=${actorParameter} OR (b.passenger_id=${actorParameter} AND b.discount_amount > 0))
      AND b.fare_status='FINALIZED'
      THEN (b.base_amount + b.platform_fee)::text END AS "originalFareAmount",
    CASE WHEN t.driver_id=${actorParameter} THEN
      (SELECT driver_credit_vnd::text FROM booking_wallet_settlements s WHERE s.booking_id=b.id) END AS "walletDriverCreditVnd",
    CASE WHEN t.driver_id=${actorParameter} THEN coalesce(
      (SELECT driver_credit_vnd::numeric FROM booking_wallet_settlements s WHERE s.booking_id=b.id),
      b.driver_earnings) END AS "driverEarnings",
    CASE WHEN t.driver_id=${actorParameter} THEN (SELECT jsonb_build_object('enrollmentId',e.id,'status',e.status,'mode',e.mode)
    FROM recurring_trip_enrollments e WHERE e.passenger_id=b.passenger_id AND EXISTS(
      SELECT 1 FROM recurring_trip_enrollment_occurrences r WHERE r.enrollment_id=e.id AND r.booking_id=b.id
    )
    ORDER BY e.created_at DESC,e.id DESC LIMIT 1) ELSE NULL END AS "recurringEnrollment"`;
}

function page(items: BookingDto[], rows: any[], first: number): BookingPage {
  const last = rows[Math.min(first, rows.length) - 1];
  return {
    items,
    hasNextPage: rows.length > first,
    endCursor: last
      ? Buffer.from(JSON.stringify([last.cursor_time, last.id])).toString(
          "base64url",
        )
      : null,
  };
}

@Injectable()
export class BookingQueryService {
  async myBookingIdByRequest(passengerId: string, requestId: string): Promise<string | null> {
    if (!isUUID(requestId)) throw new BadRequestException('Mã yêu cầu không hợp lệ.');
    const [row] = await this.db.query(
      'SELECT id FROM bookings WHERE passenger_id = $1 AND client_request_id = $2',
      [passengerId, requestId],
    );
    return row?.id ?? null;
  }

  constructor(
    private readonly db: DataSource,
    @Optional() private readonly storage?: StorageService,
  ) {}

  private async toDto(row: any): Promise<BookingDto> {
    const { storedDriverAvatar, storedVehiclePhoto, driverId, ...rest } = row;
    const dto = Object.assign(new BookingDto(), rest);
    if (storedDriverAvatar && this.storage) {
      dto.driverAvatarUrl = this.storage.isGoogleAvatar(storedDriverAvatar)
        ? storedDriverAvatar
        : await this.storage
            .getReadSasUrl(storedDriverAvatar, driverId, "AVATAR")
            .catch(() => null);
    } else {
      dto.driverAvatarUrl = null;
    }
    dto.vehiclePhotoUrl = storedVehiclePhoto && this.storage
      ? await this.storage.getReadSasUrl(storedVehiclePhoto, driverId, "VEHICLE_PHOTO").catch(() => null)
      : null;
    return dto;
  }

  async findForActor(actorId: string, bookingId: string): Promise<BookingDto> {
    const rows = await this.db.query(
      `SELECT ${actorFields("$2")}, b.estimated_fare_details AS "estimatedFareDetails",
      (SELECT sum((s.end_fraction-s.start_fraction)*l.distance_meters)::double precision
       FROM booking_segments s JOIN trip_legs l ON l.id=s.trip_leg_id
       WHERE s.booking_id=b.id) AS "bookedDistanceMeters"
      FROM bookings b JOIN trips t ON t.id=b.trip_id
      JOIN users u ON u.id=b.passenger_id JOIN users d ON d.id=t.driver_id
      LEFT JOIN vehicles v ON v.id=t.vehicle_id
      WHERE b.id=$1 AND (b.passenger_id=$2 OR t.driver_id=$2)`,
      [bookingId, actorId],
    );
    if (!rows.length) throw new NotFoundException("Không tìm thấy đặt chỗ.");
    return this.toDto(rows[0]);
  }

  async listForActor(
    actorId: string,
    first = 20,
    after?: string,
    scope: BookingListScope = BookingListScope.ALL,
    terminalOnly = false,
  ): Promise<BookingPage> {
    if (!Number.isInteger(first) || first < 1 || first > 100)
      throw new BadRequestException("Số lượng đặt chỗ không hợp lệ.");
    if (!Object.values(BookingListScope).includes(scope))
      throw new BadRequestException("Phạm vi đặt chỗ không hợp lệ.");
    const cursor = parseCursor(after);
    const rows = await this.db.query(
      `SELECT ${actorFields("$1")},
      to_char(b.requested_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
      FROM bookings b JOIN trips t ON t.id=b.trip_id JOIN users u ON u.id=b.passenger_id
      JOIN users d ON d.id=t.driver_id LEFT JOIN vehicles v ON v.id=t.vehicle_id
      WHERE ${scope === BookingListScope.PASSENGER ? "b.passenger_id=$1" : "(b.passenger_id=$1 OR t.driver_id=$1)"}
      ${terminalOnly ? "AND b.status IN ('COMPLETED','CANCELLED','REJECTED','EXPIRED')" : ""}
      ${cursor ? "AND (b.requested_at,b.id)<($3::timestamptz,$4::uuid)" : ""}
      ORDER BY b.requested_at DESC,b.id DESC LIMIT $2`,
      cursor ? [actorId, first + 1, ...cursor] : [actorId, first + 1],
    );
    const items = await Promise.all(
      rows.slice(0, first).map((row: any) => this.toDto(row)),
    );
    return page(items, rows, first);
  }

  async upcomingForPassenger(passengerId: string): Promise<BookingDto[]> {
    return (await this.upcomingPageForPassenger(passengerId, 3)).items;
  }

  async upcomingPageForPassenger(passengerId: string, first = 20, after?: string): Promise<BookingPage> {
    if (!Number.isInteger(first) || first < 1 || first > 100)
      throw new BadRequestException("Số lượng đặt chỗ không hợp lệ.");
    const cursor = parseCursor(after);
    const rows = await this.db.query(
      `SELECT ${actorFields("$1")},
      to_char(b.planned_pickup_time AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
      FROM bookings b JOIN trips t ON t.id=b.trip_id JOIN users u ON u.id=b.passenger_id
      JOIN users d ON d.id=t.driver_id LEFT JOIN vehicles v ON v.id=t.vehicle_id
      WHERE b.passenger_id=$1 AND b.status IN ('PENDING','CONFIRMED')
        AND b.planned_pickup_time>clock_timestamp() AND t.status='PUBLISHED'
        AND (b.status<>'PENDING' OR b.expires_at>clock_timestamp())
      ${cursor ? "AND (b.planned_pickup_time,b.id)>($3::timestamptz,$4::uuid)" : ""}
      ORDER BY b.planned_pickup_time,b.id LIMIT $2`,
      cursor ? [passengerId, first + 1, ...cursor] : [passengerId, first + 1],
    );
    const items = await Promise.all(rows.slice(0, first).map((row: any) => this.toDto(row)));
    return page(items, rows, first);
  }

  async listForDriverTrip(
    driverId: string,
    tripId: string,
    first = 20,
    after?: string,
    status?: string,
  ): Promise<BookingPage> {
    if (!Number.isInteger(first) || first < 1 || first > 100)
      throw new BadRequestException("Số lượng đặt chỗ không hợp lệ.");
    const cursor = parseCursor(after);
    const owned = await this.db.query(
      "SELECT id FROM trips WHERE id=$1 AND driver_id=$2",
      [tripId, driverId],
    );
    if (!owned.length) throw new NotFoundException("Không tìm thấy chuyến đi.");
    const rows = await this.db.query(
      `SELECT ${actorFields("$2")},
      to_char(b.planned_pickup_time AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
      FROM bookings b JOIN trips t ON t.id=b.trip_id JOIN users u ON u.id=b.passenger_id
      JOIN users d ON d.id=t.driver_id LEFT JOIN vehicles v ON v.id=t.vehicle_id
      WHERE b.trip_id=$1 AND t.driver_id=$2 AND ($4::text IS NULL OR b.status=$4)
      ${cursor ? "AND (b.planned_pickup_time,b.id)>($5::timestamptz,$6::uuid)" : ""}
      ORDER BY b.planned_pickup_time ASC,b.id ASC LIMIT $3`,
      cursor
        ? [tripId, driverId, first + 1, status ?? null, ...cursor]
        : [tripId, driverId, first + 1, status ?? null],
    );
    const items = await Promise.all(
      rows.slice(0, first).map((row: any) => this.toDto(row)),
    );
    return page(items, rows, first);
  }

  async pendingCountsForDriver(
    driverId: string,
  ): Promise<TripPendingBookingCount[]> {
    return this.db.query(
      `SELECT t.id AS "tripId",count(b.id)::int AS count FROM trips t
      JOIN bookings b ON b.trip_id=t.id AND b.status='PENDING'
      WHERE t.driver_id=$1 AND t.status='PUBLISHED'
      GROUP BY t.id`,
      [driverId],
    );
  }
}
