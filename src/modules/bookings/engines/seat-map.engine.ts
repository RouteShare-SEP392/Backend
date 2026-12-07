import { LegSpan, minimumAvailableSeats } from './seat-capacity.engine';

export interface SeatMapReservation extends LegSpan {
  seatsBooked: number;
  pickupLabel: string;
  dropoffLabel: string;
  // Saved route distance to an actual dropoff, supplied only for trip history.
  dropoffRouteMeters?: number | null;
}

const HISTORY_DROPOFF_GROUP_METERS = 100;

export function buildSeatMap(total: number, legs: readonly {id: string; fromLabel: string; toLabel: string}[], reservations: readonly SeatMapReservation[]) {
  return legs.flatMap(leg => {
    const occupied = reservations.filter(r => r.tripLegId === leg.id);
    const points = new Map<number, string>([[0, leg.fromLabel], [1, leg.toLabel]]);
    const pickupBoundaries = new Set<number>();
    const dropoffDistances = new Map<number, number>();
    for (const row of occupied) {
      const start = Number(row.startFraction), end = Number(row.endFraction);
      pickupBoundaries.add(start);
      if (row.dropoffRouteMeters != null) dropoffDistances.set(end, row.dropoffRouteMeters);
      if (start > 0 && start < 1 && !points.has(start)) points.set(start, row.pickupLabel);
      if (end > 0 && end < 1 && !points.has(end)) points.set(end, row.dropoffLabel);
    }
    const ordered = [...points.keys()].sort((a,b) => a-b);
    const boundaries: number[] = [];
    for (let index = 0; index < ordered.length; index++) {
      const first = ordered[index];
      const firstMeters = dropoffDistances.get(first);
      if (firstMeters != null && !pickupBoundaries.has(first)) {
        while (index + 1 < ordered.length) {
          const next = ordered[index + 1];
          const nextMeters = dropoffDistances.get(next);
          if (
            pickupBoundaries.has(next) ||
            nextMeters == null ||
            nextMeters - firstMeters > HISTORY_DROPOFF_GROUP_METERS
          ) break;
          index++;
        }
      }
      // Keep the final dropoff of the cluster; calculate capacity from the original reservations.
      boundaries.push(ordered[index]);
    }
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
