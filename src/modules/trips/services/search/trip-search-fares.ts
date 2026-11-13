import { DataSource } from "typeorm";
import { discountedEstimate, effectiveRepeatPassengerRate } from "../../../bookings/engines/repeat-passenger-discount.engine";
import { LegSpan } from "../../../bookings/engines/seat-capacity.engine";
import { TripSearchMatch } from "../../dto/trip-search-match.dto";

export async function attachSearchFares(
  database: DataSource,
  matches: TripSearchMatch[],
  intervals: Map<string, LegSpan[]>,
  seats: number,
  cap: number,
  passengerId: string,
) {
  if (!matches.length) return;
  const rows: Array<{ trip_id: string; base: string; saved: number }> = await database.query(
    `WITH spans AS (
       SELECT * FROM jsonb_to_recordset($1::jsonb)
         AS s(trip_id uuid, leg_id uuid, lo numeric, hi numeric)
     ), occupied AS (
       SELECT s.* FROM booking_segments s
       JOIN bookings b ON b.id = s.booking_id AND b.status = 'CONFIRMED'
       WHERE s.trip_id IN (SELECT trip_id FROM spans)
     ), boundaries AS (
       SELECT trip_id, leg_id, lo AS at FROM spans
       UNION SELECT trip_id, leg_id, hi FROM spans
       UNION
       SELECT s.trip_id, s.leg_id, greatest(s.lo, o.start_fraction)
       FROM spans s JOIN occupied o ON o.trip_leg_id = s.leg_id
       WHERE o.start_fraction < s.hi AND o.end_fraction > s.lo
       UNION
       SELECT s.trip_id, s.leg_id, least(s.hi, o.end_fraction)
       FROM spans s JOIN occupied o ON o.trip_leg_id = s.leg_id
       WHERE o.start_fraction < s.hi AND o.end_fraction > s.lo
     ), slices AS (
       SELECT *, lead(at) OVER (PARTITION BY trip_id, leg_id ORDER BY at) AS next
       FROM boundaries
     ), totals AS (
       SELECT s.trip_id, round(sum((l.distance_meters * l.cost_per_km *
         ST_Length(ST_LineSubstring(r.geometry, s.at::float8, s.next::float8)::geography) /
         NULLIF(ST_Length(r.geometry::geography), 0) / 1000 *
         $2::numeric / ($2::numeric + coalesce(seats.count, 0)))::numeric), 2) AS base
       FROM slices s JOIN trip_legs l ON l.id = s.leg_id
       JOIN trip_route_legs r ON r.id = l.route_leg_id
       LEFT JOIN LATERAL (
         SELECT sum(o.seats_booked) AS count FROM occupied o
         WHERE o.trip_leg_id = s.leg_id AND o.start_fraction < s.next AND o.end_fraction > s.at
       ) seats ON true
       WHERE s.next IS NOT NULL GROUP BY s.trip_id
     )
     SELECT totals.trip_id, totals.base, coalesce(p.discount_percent, 0) AS saved
     FROM totals JOIN trips t ON t.id = totals.trip_id
     LEFT JOIN driver_passenger_preferences p
       ON p.driver_id = t.driver_id AND p.passenger_id = $3 AND p.is_active`,
    [JSON.stringify([...intervals].flatMap(([trip_id, spans]) => spans.map(span => ({
      trip_id, leg_id: span.tripLegId, lo: span.startFraction, hi: span.endFraction,
    })))), seats, passengerId],
  );
  const byTrip = new Map(rows.map(row => [row.trip_id, row]));
  for (const match of matches) {
    const row = byTrip.get(match.trip.id);
    if (!row || row.base == null) continue;
    const fee = match.trip.platformFeePercentSnapshot ?? "10";
    const rate = effectiveRepeatPassengerRate(row.saved, cap, fee);
    match.originalEstimatedTotalAmount = discountedEstimate(row.base, 0, fee);
    match.estimatedTotalAmount = discountedEstimate(row.base, rate, fee);
    match.repeatPassengerDiscountPercent = rate;
  }
}
