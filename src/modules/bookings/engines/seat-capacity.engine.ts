import { BadRequestException } from '@nestjs/common';

export interface RoutePosition { tripLegId: string; sequenceOrder: number; fraction: string }
export interface LegSpan { tripLegId: string; startFraction: string; endFraction: string }

const SCALE = 1_000_000_000;
function units(value: string): number {
  if (!/^(?:0(?:\.\d{1,9})?|1(?:\.0{1,9})?)$/.test(value))
    throw new BadRequestException('Vị trí trên tuyến không hợp lệ');
  return Math.round(Number(value) * SCALE);
}
const fraction = (value: number) => (value / SCALE).toFixed(9);

export function buildLegSpans(pickup: RoutePosition, dropoff: RoutePosition, orderedLegs: readonly { id: string; sequenceOrder: number }[]): LegSpan[] {
  const start = orderedLegs.findIndex(leg => leg.id === pickup.tripLegId && leg.sequenceOrder === pickup.sequenceOrder);
  const end = orderedLegs.findIndex(leg => leg.id === dropoff.tripLegId && leg.sequenceOrder === dropoff.sequenceOrder);
  const p = units(pickup.fraction), d = units(dropoff.fraction);
  if (start < 0 || end < start || (start === end && p >= d))
    throw new BadRequestException('Điểm đón phải trước điểm trả trên tuyến');
  const spans: LegSpan[] = [];
  for (let i = start; i <= end; i++) {
    const from = i === start ? p : 0;
    const to = i === end ? d : SCALE;
    if (from < to) spans.push({ tripLegId: orderedLegs[i].id, startFraction: fraction(from), endFraction: fraction(to) });
  }
  if (!spans.length) throw new BadRequestException('Quãng đường đặt chỗ phải lớn hơn 0');
  return spans;
}

export function minimumAvailableSeats(totalSeats: number, candidate: readonly LegSpan[], confirmed: readonly (LegSpan & { seatsBooked: number })[]): number {
  let minimum = totalSeats;
  for (const span of candidate) {
    const start = units(span.startFraction), end = units(span.endFraction);
    if (start >= end) throw new BadRequestException('Khoảng đường đặt chỗ không hợp lệ');
    const events: { position: number; delta: number }[] = [];
    for (const occupied of confirmed) {
      if (occupied.tripLegId !== span.tripLegId) continue;
      const overlapStart = Math.max(start, units(occupied.startFraction));
      const overlapEnd = Math.min(end, units(occupied.endFraction));
      if (overlapStart < overlapEnd) {
        events.push({ position: overlapStart, delta: occupied.seatsBooked });
        events.push({ position: overlapEnd, delta: -occupied.seatsBooked });
      }
    }
    events.sort((a, b) => a.position - b.position || a.delta - b.delta);
    let occupiedSeats = 0;
    for (const event of events) {
      occupiedSeats += event.delta;
      minimum = Math.min(minimum, totalSeats - occupiedSeats);
    }
  }
  return minimum;
}
