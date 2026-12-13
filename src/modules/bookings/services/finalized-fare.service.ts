import { BadRequestException, Injectable } from "@nestjs/common";
import { EntityManager } from "typeorm";
import {
  allocateIntervalCents,
  moneyCents,
  moneyText,
  roundPayableCents,
} from "../engines/finalized-fare.engine";
import { applyFarePolicy } from "../engines/journey-fare.engine";

interface Span {
  id: string;
  booking_id: string;
  trip_leg_id: string;
  start_fraction: string;
  end_fraction: string;
  seats_booked: number;
}
@Injectable()
export class FinalizedFareService {
  async finalize(
    m: EntityManager,
    tripId: string,
    now: Date,
    feePercent: string | null,
  ): Promise<void> {
    if (feePercent === null)
      throw new BadRequestException("Chưa có tỷ lệ phí của chuyến đi.");
    const feeBasis = moneyCents(feePercent);
    if (feeBasis > 10000n)
      throw new BadRequestException("Tỷ lệ phí không hợp lệ.");
    const spans: Span[] = await m.query(
      `SELECT s.* FROM booking_segments s JOIN bookings b ON b.id=s.booking_id WHERE s.trip_id=$1 AND b.status='CONFIRMED'
   AND EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='BOARD')
   AND EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='ALIGHT')`,
      [tripId],
    );
    const intervals: Array<{ leg: string; a: number; b: number }> = [];
    for (const leg of new Set(spans.map((s) => s.trip_leg_id))) {
      const bounds = [
        ...new Set(
          spans
            .filter((s) => s.trip_leg_id === leg)
            .flatMap((s) => [Number(s.start_fraction), Number(s.end_fraction)]),
        ),
      ].sort((a, b) => a - b);
      for (let i = 1; i < bounds.length; i++)
        if (
          spans.some(
            (s) =>
              s.trip_leg_id === leg &&
              Number(s.start_fraction) < bounds[i] &&
              Number(s.end_fraction) > bounds[i - 1],
          )
        )
          intervals.push({ leg, a: bounds[i - 1], b: bounds[i] });
    }
    const priced: Array<{ leg: string; a: number; b: number; amount: string }> =
      intervals.length
        ? await m.query(
            `SELECT x.leg,x.a,x.b,
   round((l.distance_meters::numeric*ST_Length(ST_LineSubstring(r.geometry,x.a,x.b)::geography)/NULLIF(ST_Length(r.geometry::geography),0)*l.cost_per_km/1000)::numeric,2)::text AS amount
   FROM jsonb_to_recordset($1::jsonb) AS x(leg uuid,a double precision,b double precision)
   JOIN trip_legs l ON l.id=x.leg AND l.trip_id=$2 JOIN trip_route_legs r ON r.id=l.route_leg_id`,
            [JSON.stringify(intervals), tripId],
          )
        : [];
    if (priced.length !== intervals.length)
      throw new BadRequestException("Thiếu dữ liệu lộ trình để chốt chi phí.");
    const totals = new Map(spans.map((s) => [s.id, 0n]));
    for (const i of priced) {
      const occupants = spans.filter(
        (s) =>
          s.trip_leg_id === i.leg &&
          Number(s.start_fraction) < i.b &&
          Number(s.end_fraction) > i.a,
      );
      for (const part of allocateIntervalCents(
        i.amount,
        occupants.map((s) => ({ id: s.id, seats: s.seats_booked })),
      ))
        totals.set(part.id, totals.get(part.id)! + part.cents);
    }
    for (const span of spans)
      await m.query(
        "UPDATE booking_segments SET segment_amount=$2,finalized_at=$3 WHERE id=$1",
        [span.id, moneyText(totals.get(span.id)!), now],
      );
    const bookings: Array<{ id: string; discount_percent: string; round_payable_to_hundreds: boolean; round_payable_to_units: boolean }> =
      await m.query(
        `SELECT id,discount_percent,round_payable_to_hundreds,round_payable_to_units FROM bookings WHERE trip_id=$1 AND status='CONFIRMED' ORDER BY id FOR UPDATE`,
        [tripId],
      );
    for (const b of bookings) {
      if (!spans.some((s) => s.booking_id === b.id))
        throw new BadRequestException("Thiếu chặng đặt chỗ để chốt chi phí.");
      const base = spans
        .filter((s) => s.booking_id === b.id)
        .reduce((n, s) => n + totals.get(s.id)!, 0n);
      const discountBasis = moneyCents(String(b.discount_percent));
      if (discountBasis > 10000n)
        throw new BadRequestException("Tỷ lệ giảm không hợp lệ.");
      const discount = (base * discountBasis + 5000n) / 10000n;
      const unroundedTotal = base - discount;
      const total = b.round_payable_to_hundreds ? roundPayableCents(unroundedTotal) : unroundedTotal;
      const fee = (base * feeBasis + 5000n) / 10000n;
      const fare = b.round_payable_to_units
        ? applyFarePolicy(moneyText(base), String(b.discount_percent), moneyText(feeBasis), "UNIT")
        : { baseAmount: moneyText(base), discountAmount: moneyText(discount), totalAmount: moneyText(total), platformFee: moneyText(fee), driverEarnings: moneyText(total - fee) };
      await m.query(
        `UPDATE bookings SET fare_status='FINALIZED',base_amount=$2,discount_amount=$3,total_amount=$4,platform_fee=$5,driver_earnings=$6,status='COMPLETED' WHERE id=$1`,
        [
          b.id,
          fare.baseAmount,
          fare.discountAmount,
          fare.totalAmount,
          fare.platformFee,
          fare.driverEarnings,
        ],
      );
    }
    await m.query(
      `UPDATE bookings SET fare_status='FINALIZED',base_amount=0,discount_amount=0,total_amount=0,platform_fee=0,driver_earnings=0 WHERE trip_id=$1 AND cancellation_reason_code='PASSENGER_ABSENCE_REPORTED'`,
      [tripId],
    );
  }
}
