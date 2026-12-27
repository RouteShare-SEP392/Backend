import type { DataSource } from 'typeorm';
import type { TripSearchMatch } from '../../dto/trip-search-match.dto';
import type { LegSpan } from '../../../bookings/engines/seat-capacity.engine';
import { encodePolyline } from '../../../maps/utils/polyline';

// GraphQL reads the field lazily. One promise per search, including nested options.
export function attachSegmentGeometry(
  db: DataSource,
  matches: TripSearchMatch[],
  intervals: Map<string, LegSpan[]>,
) {
  async function load() {
    const spans = matches.flatMap((m, idx) =>
      (intervals.get(String(idx)) ?? []).map((s, ord) => ({
        idx,
        ord,
        trip: m.trip.id,
        leg: s.tripLegId,
        a: Number(s.startFraction),
        b: Number(s.endFraction),
      })),
    );
    if (!spans.length) return [];
    const rows: { idx: number; ord: number; points: number[][] }[] = await db.query(
      `
SELECT s.idx,s.ord, ST_AsGeoJSON(part.line)::json->'coordinates' AS points
FROM jsonb_to_recordset($1::jsonb) AS s(idx int,ord int,trip uuid,leg uuid,a double precision,b double precision)
JOIN trip_legs l ON l.id=s.leg AND l.trip_id=s.trip
JOIN trip_route_legs r ON r.id=l.route_leg_id AND r.trip_id=s.trip
CROSS JOIN LATERAL (SELECT ST_LineSubstring(r.geometry,s.a,s.b) AS line) part
WHERE s.a>=0 AND s.b<=1 AND s.a<s.b AND GeometryType(part.line)='LINESTRING'
ORDER BY s.idx,s.ord`,
      [JSON.stringify(spans)],
    );
    const groups = matches.map(() => [] as number[][][]);
    for (const row of rows) groups[row.idx].push(row.points);
    return groups.map((parts, i) =>
      parts.length &&
      parts.length === intervals.get(String(i))?.length &&
      parts.every((p) => p?.length >= 2)
        ? encodePolyline(parts.flat().map(([longitude, latitude]) => ({ longitude, latitude })))
        : null,
    );
  }
  let pending: ReturnType<typeof load> | undefined;
  matches.forEach((match, i) =>
    Object.defineProperty(match, 'segmentPolyline', {
      get: () => (pending ??= load()).then((lines) => lines[i] ?? null),
    }),
  );
}
