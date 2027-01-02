import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { RouteCandidatePosition } from './trip-route-candidates.service';

export interface SavedPositionRequest {key:string;legId:string;hint:string;latitude:number;longitude:number;selected?:{latitude:number;longitude:number}}
export async function projectSavedPositions(manager:EntityManager,tripId:string,requests:readonly SavedPositionRequest[],radius:number):Promise<Map<string,RouteCandidatePosition>> {
  if(!requests.length) return new Map();
  for(const r of requests) if(!/^(?:0(?:\.\d{1,9})?|1(?:\.0{1,9})?)$/.test(r.hint))
    throw new BadRequestException('Vị trí trên tuyến không hợp lệ.');
  const rows=await manager.query(`WITH requested AS (
    SELECT key,leg_id,hint,ST_SetSRID(ST_Point(longitude,latitude),4326) AS requested,
      CASE WHEN map_lon IS NOT NULL THEN ST_SetSRID(ST_Point(map_lon,map_lat),4326) END AS selected_point
    FROM jsonb_to_recordset($2::jsonb) AS x(key text,leg_id uuid,hint numeric,longitude double precision,latitude double precision,map_lon double precision,map_lat double precision)
  ), route AS (
    SELECT q.*,tl.id,tl.sequence_order,r.geometry,r.duration_seconds,s.planned_departure_time
    FROM requested q JOIN trip_legs tl ON tl.id=q.leg_id AND tl.trip_id=$1
    JOIN trip_route_legs r ON r.id=tl.route_leg_id AND r.trip_id=tl.trip_id
    JOIN trip_stops s ON s.trip_id=tl.trip_id AND s.sequence_order=tl.sequence_order
  ), edges AS (
    SELECT route.*,n,ST_MakeLine(ST_PointN(geometry,n),ST_PointN(geometry,n+1)) AS edge
    FROM route CROSS JOIN LATERAL generate_series(1,ST_NPoints(geometry)-1) n
  ), measured AS (
    SELECT edges.*,ST_Length(edge) AS edge_length,ST_Length(geometry) AS total_length,
      coalesce(sum(ST_Length(edge)) OVER(PARTITION BY key ORDER BY n ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS prefix_length
    FROM edges
  ), projected AS (
    SELECT *,ST_ClosestPoint(edge,coalesce(selected_point,requested)) AS snapped,
      round(((prefix_length+ST_LineLocatePoint(edge,coalesce(selected_point,requested))*edge_length)/nullif(total_length,0))::numeric,9) AS fraction
    FROM measured WHERE edge_length>0 AND total_length>0
  ), ranked AS (
    SELECT *,row_number() OVER(PARTITION BY key ORDER BY
      CASE WHEN selected_point IS NOT NULL THEN ST_Distance(selected_point::geography,snapped::geography) END,
      abs(fraction-hint),ST_Distance(requested::geography,snapped::geography),n) AS rank
    FROM projected WHERE ST_DWithin(coalesce(selected_point,requested)::geography,snapped::geography,$3)
      AND (selected_point IS NOT NULL OR abs(fraction-hint)<=0.02)
  ) SELECT key,id,sequence_order,fraction,ST_X(snapped) AS longitude,ST_Y(snapped) AS latitude,
    ST_Distance(requested::geography,snapped::geography) AS distance_meters,
    planned_departure_time+duration_seconds*fraction*interval '1 second' AS planned_at
    FROM ranked WHERE rank=1`,[tripId,JSON.stringify(requests.map(r=>({key:r.key,leg_id:r.legId,hint:r.hint,latitude:r.latitude,longitude:r.longitude,map_lon:r.selected?.longitude,map_lat:r.selected?.latitude}))),Math.min(radius,5000)]);
  return new Map(rows.map(row=>[row.key,{tripLegId:row.id,sequenceOrder:Number(row.sequence_order),fraction:Number(row.fraction).toFixed(9),
    longitude:Number(row.longitude),latitude:Number(row.latitude),distanceMeters:Number(row.distance_meters),plannedAt:new Date(row.planned_at)}]));
}

export async function projectPublishedBoundaries(manager:EntityManager,tripId:string,requests:SavedPositionRequest[]):Promise<Map<string,RouteCandidatePosition>> {
  if (!requests.length) return new Map();
  const rows=await manager.query(`
    SELECT q.key,l.id,l.sequence_order,s.longitude,s.latitude,q.pickup,
      CASE WHEN q.pickup THEN s.planned_departure_time ELSE s.planned_arrival_time END AS planned_at
    FROM jsonb_to_recordset($2::jsonb) AS q(key text,leg_id uuid,pickup boolean,longitude double precision,latitude double precision)
    JOIN trip_legs l ON l.trip_id=$1 AND l.id=q.leg_id
    JOIN trip_stops s ON s.trip_id=l.trip_id AND s.id=CASE WHEN q.pickup THEN l.from_stop_id ELSE l.to_stop_id END
    WHERE (CASE WHEN q.pickup THEN s.allows_pickup ELSE s.allows_dropoff END)
      AND ST_DWithin(ST_SetSRID(ST_Point(s.longitude,s.latitude),4326)::geography,
                     ST_SetSRID(ST_Point(q.longitude,q.latitude),4326)::geography,1)
  `,[tripId,JSON.stringify(requests.flatMap(r=>{
    const pickup=r.key.endsWith(':pickup');
    return Number(r.hint)===(pickup?0:1)?[{key:r.key,leg_id:r.legId,pickup,latitude:r.latitude,longitude:r.longitude}]:[];
  }))]);
  return new Map(rows.map(row=>[row.key,{tripLegId:row.id,sequenceOrder:Number(row.sequence_order),
    fraction:(row.pickup?0:1).toFixed(9),latitude:Number(row.latitude),longitude:Number(row.longitude),
    distanceMeters:0,plannedAt:new Date(row.planned_at)}]));
}

/** Resolve a published stop from its canonical leg boundary, scoped to the trip. */
export async function resolvePublishedStop(
  manager: EntityManager,
  tripId: string,
  request: SavedPositionRequest,
  kind: 'pickup' | 'dropoff',
  radius: number,
  endpointsOnly = false,
): Promise<(RouteCandidatePosition & { stopId: string; meetingLabel: string }) | undefined> {
  const pickup = kind === 'pickup';
  const fraction = pickup ? 0 : 1;
  if (Number(request.hint) !== fraction) return undefined;
  const [row] = await manager.query(`
    SELECT s.id AS stop_id, l.id AS leg_id, l.sequence_order, s.latitude, s.longitude, s.planned_arrival_time,
      COALESCE(NULLIF(BTRIM(s.stop_name), ''), s.stop_address) AS meeting_label,
      CASE WHEN $3::boolean THEN s.planned_departure_time ELSE s.planned_arrival_time END AS planned_at,
      ST_Distance(p.saved::geography, p.requested::geography) AS distance
    FROM trip_legs l
    JOIN trip_stops s ON s.trip_id=l.trip_id
      AND s.id=CASE WHEN $3::boolean THEN l.from_stop_id ELSE l.to_stop_id END
    CROSS JOIN LATERAL (
      SELECT ST_SetSRID(ST_Point(s.longitude,s.latitude),4326) AS saved,
        ST_SetSRID(ST_Point($4,$5),4326) AS requested
    ) p
    WHERE l.trip_id=$1 AND l.id=$2
      AND (NOT $7::boolean OR (l.sequence_order=0 AND NOT EXISTS (
        SELECT 1 FROM trip_legs extra WHERE extra.trip_id=l.trip_id AND extra.sequence_order>0)))
      AND CASE WHEN $3::boolean THEN s.allows_pickup ELSE s.allows_dropoff END
      AND ST_DWithin(p.saved::geography, p.requested::geography, $6)
  `, [tripId, request.legId, pickup, request.longitude, request.latitude, radius, endpointsOnly]);
  if (!row) return undefined;
  return {
    stopId: row.stop_id, meetingLabel: row.meeting_label, tripLegId: row.leg_id,
    sequenceOrder: Number(row.sequence_order), fraction: fraction.toFixed(9),
    latitude: Number(row.latitude), longitude: Number(row.longitude),
    plannedAt: new Date(row.planned_at), arrivalAt: new Date(row.planned_arrival_time),
    distanceMeters: Number(row.distance),
  };
}
