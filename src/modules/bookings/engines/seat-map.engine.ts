import { LegSpan, minimumAvailableSeats } from './seat-capacity.engine';

export interface SeatMapReservation extends LegSpan {
  seatsBooked: number;
  pickupLabel: string;
  dropoffLabel: string;
}
export function buildSeatMap(total: number, legs: readonly {id: string; fromLabel: string; toLabel: string}[], reservations: readonly SeatMapReservation[]) {
  return legs.flatMap(leg => {
    const occupied = reservations.filter(r => r.tripLegId === leg.id);
    const points = new Map<number, string>([[0, leg.fromLabel], [1, leg.toLabel]]);
    for (const row of occupied) {
      const start = Number(row.startFraction), end = Number(row.endFraction);
      if (start > 0 && start < 1 && !points.has(start)) points.set(start, row.pickupLabel);
      if (end > 0 && end < 1 && !points.has(end)) points.set(end, row.dropoffLabel);
    }
    const boundaries = [...points.keys()].sort((a,b) => a-b);
    return boundaries.slice(0,-1).map((start, i) => {
      const end = boundaries[i+1];
      const availableSeats = minimumAvailableSeats(total, [{tripLegId: leg.id,
        startFraction: start.toFixed(9), endFraction: end.toFixed(9)}], occupied);
      return {tripLegId: leg.id, startFraction: start.toFixed(9), endFraction: end.toFixed(9),
        fromLabel: points.get(start)!, toLabel: points.get(end)!,
        reservedSeats: total - availableSeats, availableSeats};
    });
  });
}
