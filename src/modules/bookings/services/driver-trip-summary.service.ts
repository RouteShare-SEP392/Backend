import { DRIVER_RECEIPT_BOOKINGS, DRIVER_RECEIPT_TOTALS } from '../engines/driver-receipt-totals';
import { Injectable, NotFoundException } from "@nestjs/common";
import { DataSource } from "typeorm";
import { buildSeatMap, SeatMapReservation } from "../engines/seat-map.engine";
import { DriverTripSummary } from "../dto/driver-trip-summary.dto";

@Injectable()
export class DriverTripSummaryService {
  constructor(private readonly db: DataSource) {}
  async get(driverId: string, tripId: string): Promise<DriverTripSummary> {
    const [trip] = await this.db.query(
      "SELECT total_seats_offered,status FROM trips WHERE id=$1 AND driver_id=$2",
      [tripId, driverId],
    );
    if (!trip) throw new NotFoundException("Không tìm thấy chuyến đi.");
    const [legs, occupied, counts, mapBookings] = await Promise.all([
      this.db.query(
        `SELECT l.id,coalesce(nullif(a.stop_name,''),a.stop_address) AS "fromLabel",
        coalesce(nullif(z.stop_name,''),z.stop_address) AS "toLabel"
        FROM trip_legs l JOIN trip_stops a ON a.id=l.from_stop_id JOIN trip_stops z ON z.id=l.to_stop_id
        WHERE l.trip_id=$1 ORDER BY l.sequence_order`,
        [tripId],
      ),
      this.db.query(
        `SELECT s.trip_leg_id AS "tripLegId",s.start_fraction AS "startFraction",
        s.end_fraction AS "endFraction",s.seats_booked AS "seatsBooked",
        COALESCE(NULLIF(BTRIM(b.pickup_meeting_label), ''), 'Điểm đón trên tuyến') AS "pickupLabel",
        COALESCE(NULLIF(BTRIM(b.dropoff_meeting_label), ''), 'Điểm trả trên tuyến') AS "dropoffLabel",
        CASE WHEN $2::boolean AND s.trip_leg_id=b.dropoff_trip_leg_id AND s.end_fraction=b.dropoff_fraction
          AND s.end_fraction>0 AND r.geometry IS NOT NULL
          THEN ST_Length(ST_LineSubstring(r.geometry,0,s.end_fraction::double precision)::geography)
        END AS "dropoffRouteMeters"
        FROM booking_segments s JOIN bookings b ON b.id=s.booking_id
        LEFT JOIN trip_legs l ON $2::boolean AND l.id=s.trip_leg_id
        LEFT JOIN trip_route_legs r ON r.id=l.route_leg_id
        WHERE s.trip_id=$1 AND (b.status='CONFIRMED' OR ($2::boolean AND b.status='COMPLETED')) ORDER BY b.planned_pickup_time,b.id`,
        [tripId, trip.status === "COMPLETED"],
      ),
      this.db.query(
        `SELECT count(*) FILTER (WHERE status='PENDING')::int AS "pendingCount",
        min(planned_pickup_time) FILTER (WHERE status='PENDING') AS "nextPendingPickup",
        count(*) FILTER (WHERE status IN ('CONFIRMED','COMPLETED'))::int AS "confirmedCount",
        coalesce(sum(total_amount) FILTER (WHERE status='COMPLETED' AND fare_status='FINALIZED'),0)::text AS "finalizedTotalAmount",
        coalesce(sum(platform_fee) FILTER (WHERE status='COMPLETED' AND fare_status='FINALIZED'),0)::text AS "platformFee",
        coalesce(sum(driver_earnings) FILTER (WHERE status='COMPLETED' AND fare_status='FINALIZED'),0)::text AS "driverEarnings",
        coalesce(sum(receipt_confirmed_amount) FILTER (WHERE receipt_confirmed_at IS NOT NULL),0)::text AS "collectedAmount",
        ${DRIVER_RECEIPT_TOTALS},
        sum(wallet_driver_credit) FILTER (WHERE receipt_confirmed_at IS NOT NULL AND receipt_method='WALLET')::text AS "driverWalletCredit",
        sum(wallet_platform_credit) FILTER (WHERE receipt_confirmed_at IS NOT NULL AND receipt_method='WALLET')::text AS "walletPlatformCredit",
        sum(receipt_confirmed_amount) FILTER (WHERE receipt_confirmed_at IS NOT NULL AND receipt_method='CASH')::text AS "cashCollectedAmount",
        sum(receipt_fee_due) FILTER (WHERE receipt_confirmed_at IS NOT NULL AND receipt_method='CASH')::text AS "cashPlatformFee",
        sum(wallet_fee_debited) FILTER (WHERE wallet_fee_collection_enabled AND receipt_confirmed_at IS NOT NULL)::text AS "walletFeeDebited",
        sum(wallet_fee_outstanding) FILTER (WHERE wallet_fee_collection_enabled AND receipt_confirmed_at IS NOT NULL)::text AS "walletFeeOutstanding",
        coalesce(sum(total_amount) FILTER (WHERE fare_status='FINALIZED' AND total_amount>0 AND receipt_confirmed_at IS NULL AND no_payment_reason IS NULL),0)::text AS "uncollectedAmount",
        coalesce(sum(seats_booked) FILTER (WHERE status IN ('CONFIRMED','COMPLETED')),0)::int AS "passengerJourneys"
        FROM ${DRIVER_RECEIPT_BOOKINGS} WHERE trip_id=$1`,
        [tripId],
      ),
      this.db.query(
        `SELECT b.id,coalesce(nullif(u.full_name,''),'Hành khách') AS "passengerName",
        b.seats_booked AS "seatsBooked",b.pickup_label AS "pickupLabel",b.dropoff_label AS "dropoffLabel",
        b.pickup_meeting_label AS "pickupMeetingLabel",b.dropoff_meeting_label AS "dropoffMeetingLabel",
        b.planned_pickup_time AS "plannedPickupTime",b.planned_dropoff_time AS "plannedDropoffTime",
        ST_Y(b.pickup_location) AS "pickupLatitude",ST_X(b.pickup_location) AS "pickupLongitude",
        ST_Y(b.dropoff_location) AS "dropoffLatitude",ST_X(b.dropoff_location) AS "dropoffLongitude"
        FROM bookings b JOIN users u ON u.id=b.passenger_id
        WHERE b.trip_id=$1 AND (b.status='CONFIRMED' OR ($2::boolean AND b.status='COMPLETED')) ORDER BY b.planned_pickup_time,b.id`,
        [tripId, trip.status === "COMPLETED"],
      ),
    ]);
    return {
      totalSeats: trip.total_seats_offered,
      ...counts[0],
      finalizedTotalAmount: ["COMPLETED", "CANCELLED"].includes(trip.status)
        ? counts[0].finalizedTotalAmount
        : undefined,
      platformFee: ["COMPLETED", "CANCELLED"].includes(trip.status)
        ? counts[0].platformFee
        : undefined,
      driverEarnings: ["COMPLETED", "CANCELLED"].includes(trip.status)
        ? counts[0].driverEarnings
        : undefined,
      mapBookings,
      intervals: buildSeatMap(
        trip.total_seats_offered,
        legs,
        occupied as SeatMapReservation[],
      ),
    };
  }
}
