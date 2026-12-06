import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { LegSpan } from './seat-capacity.engine';

export interface FareSpan extends LegSpan { distanceMeters: number; costPerKm: string }
export interface OccupiedFareSpan extends LegSpan { seatsBooked: number }

/** An estimate only: final fare uses actual boarded passengers. */
export async function estimateBookingFare(manager: EntityManager, spans: readonly FareSpan[],
  confirmed: readonly OccupiedFareSpan[], seatsBooked: number): Promise<string> {
  if (!Number.isInteger(seatsBooked) || seatsBooked < 1) throw new BadRequestException('Số ghế không hợp lệ.');
  let total = 0;
  for (const span of spans) {
    const start = Number(span.startFraction), end = Number(span.endFraction);
    if (!(end > start) || !Number.isFinite(Number(span.costPerKm))) throw new BadRequestException('Chặng đặt chỗ không hợp lệ.');
    const boundaries = new Set([start, end]);
    for (const occupied of confirmed) {
      if (occupied.tripLegId !== span.tripLegId) continue;
      const a = Math.max(start, Number(occupied.startFraction));
      const b = Math.min(end, Number(occupied.endFraction));
      if (a < b) {boundaries.add(a); boundaries.add(b);}
    }
    const sorted = [...boundaries].sort((a,b) => a-b);
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i], b = sorted[i+1];
      if (a >= b) continue;
      const rows = await manager.query(`SELECT tl.distance_meters *
        ST_Length(ST_LineSubstring(r.geometry,$2,$3)::geography) /
        NULLIF(ST_Length(r.geometry::geography),0) AS distance_meters
        FROM trip_legs tl JOIN trip_route_legs r ON r.id=tl.route_leg_id
        WHERE tl.id=$1`, [span.tripLegId, a, b]);
      if (rows[0]?.distance_meters == null || !Number.isFinite(Number(rows[0].distance_meters)))
        throw new BadRequestException('Không thể ước tính chi phí chặng.');
      const occupiedSeats = confirmed.filter(o => o.tripLegId === span.tripLegId &&
        Number(o.startFraction) < b && Number(o.endFraction) > a)
        .reduce((sum,o) => sum+o.seatsBooked,0);
      total += Number(rows[0].distance_meters) * Number(span.costPerKm) / 1000 *
        seatsBooked / (occupiedSeats + seatsBooked);
    }
  }
  return (Math.round((total + Number.EPSILON) * 100) / 100).toFixed(2);
}
