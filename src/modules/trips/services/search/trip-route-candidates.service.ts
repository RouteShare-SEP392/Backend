import { MATCHING } from '../../../../core/route-matching.config';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SearchTripsInput } from '../../dto/search-trips.input';
import { RoutePosition } from '../../../bookings/engines/seat-capacity.engine';
import { LatLngInput } from '../../../maps/dto/lat-lng.input';
import { tripHorizon } from '../../utils/trip-horizon';
import { BookingStatus } from '../../../bookings/enums/booking-status.enum';

export interface RouteCandidatePosition extends RoutePosition {
  latitude: number; longitude: number; distanceMeters: number; plannedAt: Date;
  stopId?: string; meetingLabel?: string; arrivalAt?: Date;
}
export interface RouteCandidatePair { tripId: string; pickup: RouteCandidatePosition; dropoff: RouteCandidatePosition }

@Injectable()
export class TripRouteCandidatesService {
  constructor(private readonly dataSource: DataSource) {}

  async findForTrip(tripId:string,pickup:LatLngInput,dropoff:LatLngInput,radiusMeters:number):Promise<RouteCandidatePair|null> {
    return (await this.findForTripCandidates(tripId,pickup,dropoff,radiusMeters))[0]??null;
  }
  async findForTripCandidates(tripId: string, pickup: LatLngInput, dropoff: LatLngInput,
    radiusMeters: number, offset=0): Promise<RouteCandidatePair[]> {
    const rows = await this.dataSource.query(`SELECT departure_time,estimated_arrival_time FROM trips
      WHERE id=$1 AND status='PUBLISHED'`, [tripId]);
    if (!rows.length) return [];
    const matches = await this.findCandidates({origin: pickup, destination: dropoff} as SearchTripsInput,
      radiusMeters, radiusMeters, new Date(Math.max(Date.now(), Date.parse(rows[0].departure_time))),
      new Date(rows[0].estimated_arrival_time), offset, tripId);
    return matches;
  }

  async findCandidates(input: SearchTripsInput, pickupRadiusMeters: number, dropoffRadiusMeters: number, windowStart: Date, windowEnd: Date, offset = 0, tripId?: string, passengerId?: string, bestRadius?: number): Promise<RouteCandidatePair[]> {
    const horizon = tripHorizon();
    const vehicleTypes = input.vehicleType ? [input.vehicleType] : input.vehicleTypes ?? null;
    const rows = await this.dataSource.query(`
      WITH requested AS (
        SELECT 'pickup'::text AS kind, ST_SetSRID(ST_Point($1,$2),4326) AS point, $5::double precision AS radius
        UNION ALL SELECT 'dropoff', ST_SetSRID(ST_Point($3,$4),4326), $6::double precision
      ), requested_heading AS (
        SELECT ST_Azimuth(ST_SetSRID(ST_Point($1,$2),4326)::geography,
                          ST_SetSRID(ST_Point($3,$4),4326)::geography) AS azimuth
      ), eligible_legs AS (
        SELECT t.id AS trip_id, tl.id AS trip_leg_id, tl.sequence_order, r.geometry, r.duration_seconds,
               s.planned_departure_time,t.booking_point_policy
        FROM trips t JOIN trip_route_legs r ON r.trip_id=t.id
        JOIN trip_legs tl ON tl.route_leg_id=r.id AND tl.trip_id=t.id
        JOIN trip_stops s ON s.trip_id=t.id AND s.sequence_order=r.sequence_order
        WHERE t.status='PUBLISHED' AND t.departure_time <= $8::timestamptz
          AND ($13::uuid IS NULL OR t.id=$13::uuid)
          AND ($14::uuid IS NULL OR (
            t.driver_id <> $14::uuid AND NOT EXISTS (
              SELECT 1 FROM bookings b
              WHERE b.trip_id=t.id AND b.passenger_id=$14::uuid
                AND (b.status=$15 OR (b.status=$16 AND b.planned_pickup_time > statement_timestamp()))
            )
          ))
          AND t.estimated_arrival_time >= $7::timestamptz
          AND t.total_seats_offered >= $24::int
          AND ($9::text[] IS NULL OR EXISTS (SELECT 1 FROM vehicles v WHERE v.id=t.vehicle_id AND v.vehicle_type::text=ANY($9::text[])))
          AND (SELECT count(*) FROM trip_legs all_tl WHERE all_tl.trip_id=t.id)
            = (SELECT count(*) FROM trip_route_legs all_r WHERE all_r.trip_id=t.id)
          AND EXISTS (SELECT 1 FROM requested q WHERE ST_DWithin(r.geometry::geography,q.point::geography,q.radius))
      ), edges AS (
        SELECT l.*, n AS edge_index, ST_MakeLine(ST_PointN(l.geometry,n),ST_PointN(l.geometry,n+1)) AS edge
        FROM eligible_legs l CROSS JOIN LATERAL generate_series(1,ST_NPoints(l.geometry)-1) n
        WHERE (l.booking_point_policy IS NULL OR l.booking_point_policy='ALONG_ROUTE_V1')
      ), measures AS (
        SELECT e.*, ST_Length(e.edge) AS edge_length,
               COALESCE(SUM(ST_Length(e.edge)) OVER (PARTITION BY e.trip_leg_id ORDER BY e.edge_index ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS prefix_length,
               ST_Length(e.geometry) AS total_length,
               SUM(ST_Length(e.edge::geography)) OVER (PARTITION BY e.trip_leg_id ORDER BY e.edge_index)
                 AS edge_end_meters
        FROM edges e
      ), projected AS (
        SELECT m.trip_id,m.trip_leg_id,m.sequence_order,m.edge_index,q.kind,
               m.edge_end_meters - ST_Distance(ST_EndPoint(m.edge)::geography,ST_ClosestPoint(m.edge,q.point)::geography) AS along_meters,
               ST_ClosestPoint(m.edge,q.point) AS snapped,
               round(((m.prefix_length+ST_LineLocatePoint(m.edge,q.point)*m.edge_length)/NULLIF(m.total_length,0))::numeric,9) AS fraction,
               ST_Distance(q.point::geography,ST_ClosestPoint(m.edge,q.point)::geography) AS distance_meters,
                m.planned_departure_time,m.duration_seconds,q.radius,
                CASE WHEN $13::uuid IS NULL THEN
                  ST_Azimuth(ST_StartPoint(m.edge)::geography,ST_EndPoint(m.edge)::geography)
                END AS edge_heading
        FROM measures m CROSS JOIN requested q
        WHERE m.edge_length>0 AND m.total_length>0
      ), ranked AS (
        SELECT x.*,
          lag(distance_meters) OVER (PARTITION BY trip_id,trip_leg_id,kind ORDER BY edge_index) AS previous_distance,
          lead(distance_meters) OVER (PARTITION BY trip_id,trip_leg_id,kind ORDER BY edge_index) AS next_distance
        FROM projected x
      ), nearby AS (
        -- Keep the original local minima. Also try one reproducible edge projection
        -- on each side of the closest point, never adding arbitrary off-route pins.
        SELECT x.*, along_meters - first_value(along_meters) OVER closest AS delta_meters,
               first_value(distance_meters) OVER closest AS closest_meters
        FROM ranked x WHERE fraction IS NOT NULL AND distance_meters <= radius
        WINDOW closest AS (PARTITION BY trip_leg_id,kind ORDER BY distance_meters,edge_index)
      ), alternatives AS (
        SELECT x.*, row_number() OVER (
          PARTITION BY trip_leg_id,kind,sign(delta_meters)
          ORDER BY CASE WHEN abs(delta_meters) BETWEEN $17::float8 AND $18::float8 THEN abs(abs(delta_meters)-$19::float8) END,
                   distance_meters,edge_index
        ) AS neighbor_rank
        FROM nearby x
      ), projected_positions AS (
        SELECT DISTINCT ON (trip_id,kind,trip_leg_id,fraction)
               trip_id,trip_leg_id,sequence_order,kind,snapped,
                fraction,distance_meters,edge_heading,
               NULL::uuid AS stop_id,NULL::text AS meeting_label,NULL::timestamptz AS arrival_at,
               planned_departure_time + duration_seconds * fraction * interval '1 second' AS planned_at
        FROM alternatives x WHERE (
            ((x.previous_distance IS NULL OR x.distance_meters<=x.previous_distance+0.001)
             AND (x.next_distance IS NULL OR x.distance_meters<=x.next_distance+0.001))
            OR (x.closest_meters>=$20::float8 AND abs(x.delta_meters) BETWEEN $17::float8 AND $18::float8 AND x.neighbor_rank=1)
          )
          AND NOT (x.kind='pickup' AND x.fraction=1 AND EXISTS (
            SELECT 1 FROM trip_legs next_leg WHERE next_leg.trip_id=x.trip_id AND next_leg.sequence_order=x.sequence_order+1))
          AND NOT (x.kind='dropoff' AND x.fraction=0 AND EXISTS (
            SELECT 1 FROM trip_legs prior_leg WHERE prior_leg.trip_id=x.trip_id AND prior_leg.sequence_order=x.sequence_order-1))
         ORDER BY trip_id,kind,trip_leg_id,fraction,distance_meters,edge_index
      ), positions AS (
        SELECT * FROM projected_positions
        UNION ALL
        SELECT l.trip_id,l.trip_leg_id,l.sequence_order,q.kind,endpoint.point,
          CASE WHEN q.kind='pickup' THEN 0 ELSE 1 END::numeric,
          ST_Distance(q.point::geography,endpoint.point::geography),
          ST_Azimuth(ST_StartPoint(l.geometry)::geography,ST_EndPoint(l.geometry)::geography),
          stop.id,COALESCE(NULLIF(BTRIM(stop.stop_name), ''),stop.stop_address),stop.planned_arrival_time,
          CASE WHEN q.kind='pickup' THEN stop.planned_departure_time ELSE stop.planned_arrival_time END
        FROM eligible_legs l CROSS JOIN requested q
        JOIN trip_stops stop ON stop.trip_id=l.trip_id
          AND stop.sequence_order=l.sequence_order + CASE WHEN q.kind='pickup' THEN 0 ELSE 1 END
        CROSS JOIN LATERAL (SELECT ST_SetSRID(ST_Point(stop.longitude, stop.latitude),4326) AS point) endpoint
        WHERE (l.booking_point_policy='PUBLISHED_STOPS_V1' OR
          (l.booking_point_policy='ENDPOINTS_ONLY_V1' AND l.sequence_order=0 AND NOT EXISTS (
            SELECT 1 FROM trip_legs extra WHERE extra.trip_id=l.trip_id AND extra.sequence_order>0)))
          AND CASE WHEN q.kind='pickup' THEN stop.allows_pickup ELSE stop.allows_dropoff END
          AND ST_DWithin(q.point::geography,endpoint.point::geography,q.radius)
      )
      SELECT p.trip_id,
             p.trip_leg_id AS pickup_leg_id,p.sequence_order AS pickup_seq,p.fraction AS pickup_fraction,
             p.stop_id AS pickup_stop_id,p.meeting_label AS pickup_meeting_label,p.arrival_at AS pickup_arrival_at,
             ST_X(p.snapped) AS pickup_lng,ST_Y(p.snapped) AS pickup_lat,p.distance_meters AS pickup_distance,p.planned_at AS pickup_at,
             d.trip_leg_id AS dropoff_leg_id,d.sequence_order AS dropoff_seq,d.fraction AS dropoff_fraction,
             d.stop_id AS dropoff_stop_id,d.meeting_label AS dropoff_meeting_label,
             ST_X(d.snapped) AS dropoff_lng,ST_Y(d.snapped) AS dropoff_lat,d.distance_meters AS dropoff_distance,d.planned_at AS dropoff_at
       FROM positions p JOIN positions d ON d.trip_id=p.trip_id AND d.kind='dropoff'
       CROSS JOIN requested_heading heading
      WHERE p.kind='pickup' AND p.planned_at BETWEEN $7::timestamptz AND $8::timestamptz
        AND p.planned_at > statement_timestamp()
        AND p.planned_at >= $10::timestamptz AND p.planned_at < $11::timestamptz
        AND (p.sequence_order<d.sequence_order OR (p.sequence_order=d.sequence_order AND p.fraction<d.fraction))
        AND p.planned_at<d.planned_at
        -- Broad radii can pair unrelated passes. Require forward displacement,
        -- and reject when both local edges face strongly away from the request.
        AND ($13::uuid IS NOT NULL OR EXISTS (SELECT 1 FROM eligible_legs eligible
          WHERE eligible.trip_id=p.trip_id AND eligible.booking_point_policy IN ('PUBLISHED_STOPS_V1','ENDPOINTS_ONLY_V1')) OR (
          cos(ST_Azimuth(p.snapped::geography,d.snapped::geography) - heading.azimuth) > 1e-9
          AND (cos(p.edge_heading - heading.azimuth) >= cos(radians($21::float8)) - 1e-12
            OR cos(d.edge_heading - heading.azimuth) >= cos(radians($21::float8)) - 1e-12)
        ))
      -- For a search, give each trip a first passage before alternative passages.
      -- A single-trip preview keeps geographic ordering.
      ORDER BY CASE WHEN $13::uuid IS NULL THEN row_number() OVER (
        PARTITION BY p.trip_id ORDER BY p.distance_meters+d.distance_meters,p.planned_at,
        p.sequence_order,p.fraction,d.sequence_order,d.fraction) END,
        CASE WHEN $25::float8 IS NOT NULL THEN
          (p.distance_meters <= $25 AND d.distance_meters <= $25) END DESC,
        CASE WHEN $26::timestamptz IS NOT NULL THEN abs(extract(epoch from p.planned_at-$26)) END,
        p.distance_meters+d.distance_meters,p.planned_at,p.trip_id,p.sequence_order,p.fraction,d.sequence_order,d.fraction
      LIMIT LEAST($23::int, GREATEST(0,$22::int-$12::int)) OFFSET $12::int
    `, [input.origin.longitude,input.origin.latitude,input.destination.longitude,input.destination.latitude,pickupRadiusMeters,dropoffRadiusMeters,windowStart,windowEnd,vehicleTypes,new Date(horizon.start),new Date(horizon.end),offset,tripId ?? null,passengerId ?? null,BookingStatus.CONFIRMED,BookingStatus.PENDING,
      MATCHING.searchNeighborMinMeters, MATCHING.searchNeighborMaxMeters, MATCHING.searchNeighborTargetMeters,
      MATCHING.searchAccessThresholdMeters, MATCHING.searchHeadingToleranceDegrees, MATCHING.searchScanLimit, tripId ? MATCHING.pageSize : MATCHING.searchScanLimit,
      input.seatsNeeded ?? 1, bestRadius ?? null, tripId ? null : input.departureTime ?? null]);
    return rows.map((row: any) => ({
      tripId: row.trip_id,
      pickup: { tripLegId: row.pickup_leg_id, sequenceOrder: Number(row.pickup_seq), fraction: Number(row.pickup_fraction).toFixed(9), longitude: Number(row.pickup_lng), latitude: Number(row.pickup_lat), distanceMeters: Number(row.pickup_distance), plannedAt: new Date(row.pickup_at), stopId: row.pickup_stop_id ?? undefined, meetingLabel: row.pickup_meeting_label ?? undefined, arrivalAt: row.pickup_arrival_at ? new Date(row.pickup_arrival_at) : undefined },
      dropoff: { tripLegId: row.dropoff_leg_id, sequenceOrder: Number(row.dropoff_seq), fraction: Number(row.dropoff_fraction).toFixed(9), longitude: Number(row.dropoff_lng), latitude: Number(row.dropoff_lat), distanceMeters: Number(row.dropoff_distance), plannedAt: new Date(row.dropoff_at), stopId: row.dropoff_stop_id ?? undefined, meetingLabel: row.dropoff_meeting_label ?? undefined },
    }));
  }
}
