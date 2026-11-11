import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { RouteCandidatePosition } from './trip-route-candidates.service';

export interface SavedPositionRequest {key:string;legId:string;hint:string;latitude:number;longitude:number}
export async function projectSavedPositions(manager:EntityManager,tripId:string,requests:readonly SavedPositionRequest[],radius:number):Promise<Map<string,RouteCandidatePosition>> {
  if(!requests.length) return new Map();
  for(const r of requests) if(!/^(?:0(?:\.\d{1,9})?|1(?:\.0{1,9})?)$/.test(r.hint))
    throw new BadRequestException('Vị trí trên tuyến không hợp lệ.');
  const rows=await manager.query(`WITH requested AS (
    SELECT key,leg_id,hint,ST_SetSRID(ST_Point(longitude,latitude),4326) AS requested
    FROM jsonb_to_recordset($2::jsonb) AS x(key text,leg_id uuid,hint numeric,longitude double precision,latitude double precision)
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
    SELECT *,ST_ClosestPoint(edge,requested) AS snapped,
      round(((prefix_length+ST_LineLocatePoint(edge,requested)*edge_length)/nullif(total_length,0))::numeric,9) AS fraction
    FROM measured WHERE edge_length>0 AND total_length>0
  ), ranked AS (
    SELECT *,row_number() OVER(PARTITION BY key ORDER BY abs(fraction-hint),ST_Distance(requested::geography,snapped::geography)) AS rank
    FROM projected WHERE ST_DWithin(requested::geography,snapped::geography,$3) AND abs(fraction-hint)<=0.02
  ) SELECT key,id,sequence_order,fraction,ST_X(snapped) AS longitude,ST_Y(snapped) AS latitude,
    ST_Distance(requested::geography,snapped::geography) AS distance_meters,
    planned_departure_time+duration_seconds*fraction*interval '1 second' AS planned_at
    FROM ranked WHERE rank=1`,[tripId,JSON.stringify(requests.map(r=>({key:r.key,leg_id:r.legId,hint:r.hint,latitude:r.latitude,longitude:r.longitude}))),Math.min(radius,5000)]);
  return new Map(rows.map(row=>[row.key,{tripLegId:row.id,sequenceOrder:Number(row.sequence_order),fraction:Number(row.fraction).toFixed(9),
    longitude:Number(row.longitude),latitude:Number(row.latitude),distanceMeters:Number(row.distance_meters),plannedAt:new Date(row.planned_at)}]));
}
