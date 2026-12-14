import { BadRequestException, Injectable } from "@nestjs/common";
import { EntityManager } from "typeorm";
import { allocateJourneyFare } from "../engines/journey-fare.engine";
import {
  allocateIntervalCents,
  moneyCents,
  moneyText,
} from "../engines/finalized-fare.engine";
import {
  FareCoverage,
  FareEvent,
  FareInterval,
  JourneyFareInput,
  RoutePosition,
} from "../engines/journey-fare.types";
import { BookingSettlementDto } from "../dto/booking-settlement.dto";
import { collectionState } from "../enums/booking-collection-state.enum";

@Injectable()
export class JourneyFareService {
  async calculate(
    m: EntityManager,
    bookingId: string,
    exitPosition: RoutePosition,
    mode: "NORMAL" | "EARLY",
  ) {
    const [target] = await m.query(
      "SELECT b.*,t.platform_fee_percent_snapshot FROM bookings b JOIN trips t ON t.id=b.trip_id WHERE b.id=$1",
      [bookingId],
    );
    if (!target || target.platform_fee_percent_snapshot == null)
      throw new BadRequestException("Thiếu dữ liệu để chốt chi phí.");
    const rows = await m.query(
      `SELECT id,seats_booked,pickup_trip_leg_id,pickup_fraction,dropoff_trip_leg_id,dropoff_fraction,discount_percent FROM bookings b WHERE trip_id=$1 AND (b.id=$2 OR EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='BOARD')) ORDER BY id`,
      [target.trip_id, bookingId],
    );
    const events: FareEvent[] = await m.query(
      `SELECT e.booking_id AS "bookingId",e.event_type AS type,json_build_object('tripLegId',e.trip_leg_id,'fraction',e.route_fraction::text) AS position,row_number() OVER(ORDER BY e.occurred_at,e.id)::int AS "order" FROM booking_stop_events e JOIN bookings b ON b.id=e.booking_id WHERE b.trip_id=$1 ORDER BY e.occurred_at,e.id`,
      [target.trip_id],
    );
    const legs = await m.query(
      `SELECT id,sequence_order AS "sequenceOrder" FROM trip_legs WHERE trip_id=$1 ORDER BY sequence_order`,
      [target.trip_id],
    );
    const coverageRows = await m.query(
      "SELECT * FROM booking_fare_allocations WHERE trip_id=$1 AND forward ORDER BY created_at,id",
      [target.trip_id],
    );
    const bounds = new Map<string, Set<string>>(
      legs.map((l) => [l.id, new Set(["0", "1"])]),
    );
    const add = (leg: string, f: string) =>
      bounds.get(leg)?.add(String(Number(f)));
    for (const b of rows) {
      add(b.pickup_trip_leg_id, b.pickup_fraction);
      add(b.dropoff_trip_leg_id, b.dropoff_fraction);
    }
    for (const e of events) add(e.position.tripLegId, e.position.fraction);
    for (const c of coverageRows) {
      add(c.trip_leg_id, c.start_fraction);
      add(c.trip_leg_id, c.end_fraction);
    }
    add(exitPosition.tripLegId, exitPosition.fraction);
    const parts: Array<{ leg: string; a: number; b: number; id: string }> = [];
    for (const [leg, values] of bounds) {
      const ordered = [...values].map(Number).sort((a, b) => a - b);
      for (let i = 1; i < ordered.length; i++)
        parts.push({
          leg,
          a: ordered[i - 1],
          b: ordered[i],
          id: `${leg}:${ordered[i - 1]}:${ordered[i]}`,
        });
    }
    // Cumulative rounded prices telescope, so splitting an interval cannot manufacture a cent.
    const intervals: FareInterval[] = await m.query(
      `SELECT x.id,x.leg AS "tripLegId",x.a::text AS "startFraction",x.b::text AS "endFraction",
      (round((l.distance_meters::numeric*l.cost_per_km/1000*ST_Length(ST_LineSubstring(r.geometry,0,x.b)::geography)/NULLIF(ST_Length(r.geometry::geography),0))::numeric,2)
       -round((l.distance_meters::numeric*l.cost_per_km/1000*ST_Length(ST_LineSubstring(r.geometry,0,x.a)::geography)/NULLIF(ST_Length(r.geometry::geography),0))::numeric,2))::text AS amount
      FROM jsonb_to_recordset($1::jsonb) AS x(id text,leg uuid,a float8,b float8) JOIN trip_legs l ON l.id=x.leg AND l.trip_id=$2 JOIN trip_route_legs r ON r.id=l.route_leg_id ORDER BY l.sequence_order,x.a`,
      [JSON.stringify(parts), target.trip_id],
    );
    if (
      intervals.length !== parts.length ||
      intervals.some((i) => i.amount == null)
    )
      throw new BadRequestException("Thiếu dữ liệu lộ trình để chốt chi phí.");
    const remaining = new Map(
        intervals.map((i) => [i.id, moneyCents(i.amount)]),
      ),
      coverage: FareCoverage[] = [];
    for (const c of coverageRows) {
      const children = intervals.filter(
        (i) =>
          i.tripLegId === c.trip_leg_id &&
          Number(i.startFraction) >= Number(c.start_fraction) &&
          Number(i.endFraction) <= Number(c.end_fraction),
      );
      const capacity = children.reduce((n, i) => n + remaining.get(i.id)!, 0n);
      if (moneyCents(c.base_amount) > capacity)
        throw new BadRequestException("Phân bổ chi phí không hợp lệ.");
      if (moneyCents(c.base_amount) === 0n) continue;
      const shares = allocateIntervalCents(
        c.base_amount,
        children
          .filter((i) => remaining.get(i.id)! > 0n)
          .map((i) => ({ id: i.id, seats: Number(remaining.get(i.id)!) })),
      );
      for (const s of shares) {
        coverage.push({
          bookingId: c.booking_id,
          intervalId: s.id,
          baseAmount: moneyText(s.cents),
        });
        remaining.set(s.id, remaining.get(s.id)! - s.cents);
      }
    }
    const input: JourneyFareInput = {
      targetBookingId: bookingId,
      mode,
      exitPosition,
      legs,
      intervals,
      events,
      coverage,
      feePercent: String(target.platform_fee_percent_snapshot),
      pickupSurchargeVnd: target.pickup_surcharge_vnd ?? 0,
      roundPayable: target.round_payable_to_units === true ? "UNIT" : target.round_payable_to_hundreds === true,
      bookings: rows.map((b) => ({
        id: b.id,
        seats: b.seats_booked,
        discountPercent: String(b.discount_percent),
        pickup: {
          tripLegId: b.pickup_trip_leg_id,
          fraction: b.pickup_fraction,
        },
        dropoff: {
          tripLegId: b.dropoff_trip_leg_id,
          fraction: b.dropoff_fraction,
        },
      })),
    };
    return { allocation: allocateJourneyFare(input), input, target };
  }

  async finalizeAtAlight(
    m: EntityManager,
    bookingId: string,
    at: Date,
    position: RoutePosition,
    mode: "NORMAL" | "EARLY",
  ): Promise<BookingSettlementDto> {
    const {
      allocation: a,
      input,
      target,
    } = await this.calculate(m, bookingId, position, mode);
    if (target.fare_status === "FINALIZED") return this.output(target);
    for (const part of a.assignments) {
      const interval = input.intervals.find((i) => i.id === part.intervalId)!;
      await m.query(
        `INSERT INTO booking_fare_allocations(trip_id,booking_id,trip_leg_id,start_fraction,end_fraction,base_amount,forward) VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [
          target.trip_id,
          bookingId,
          interval.tripLegId,
          interval.startFraction,
          interval.endFraction,
          part.baseAmount,
          part.forward,
        ],
      );
    }
    await m.query(
      `UPDATE booking_segments s SET segment_amount=coalesce((SELECT sum(a.base_amount) FROM booking_fare_allocations a WHERE a.booking_id=s.booking_id AND a.trip_leg_id=s.trip_leg_id),0),finalized_at=$2 WHERE booking_id=$1`,
      [bookingId, at],
    );
    const [row] = await m.query(
      `WITH changed AS (UPDATE bookings SET fare_status='FINALIZED',base_amount=$2,discount_amount=$3,total_amount=$4,platform_fee=$5,driver_earnings=$6,status='COMPLETED',completed_at=$7,no_payment_reason=CASE WHEN $4::numeric=0 THEN 'ZERO' ELSE NULL END WHERE id=$1 RETURNING *) SELECT * FROM changed`,
      [
        bookingId,
        a.baseAmount,
        a.discountAmount,
        a.totalAmount,
        a.platformFee,
        a.driverEarnings,
        at,
      ],
    );
    return this.output(row);
  }

  output(row: Record<string, any>): BookingSettlementDto {
    return {
      bookingId: row.id,
      fareStatus: row.fare_status,
      totalAmount: row.total_amount,
      collectionState: collectionState(row),
      receiptConfirmedAt: row.receipt_confirmed_at,
      exemptionReason: row.no_payment_reason,
    };
  }
}
