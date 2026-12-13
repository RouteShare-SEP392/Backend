import { BookingPointPolicy } from '../../enums/booking-point-policy.enum';
import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { RecurringScope, TemplatePositions } from '../../../bookings/recurring/recurring-enrollment.types';
import type { RecurringTripTemplate } from '../../entities/recurring-trip-template.entity';

export async function projectTemplateScope(manager: EntityManager, template: RecurringTripTemplate, scope: RecurringScope, radius: number): Promise<TemplatePositions> {
  const input = template.prepared.input;
  if (input?.bookingPointPolicy === BookingPointPolicy.PUBLISHED_STOPS_V1) {
    const stops = [input.origin, ...(input.waypoints ?? []), input.destination];
    // Match the confirmed stop, even when the routing provider snapped the road away from its pin.
    const matches = (stop: typeof input.origin, point: RecurringScope['pickup']) =>
      Math.abs(stop.latitude-point.latitude) <= 0.000001 &&
      Math.abs(stop.longitude-point.longitude) <= 0.000001;
    for (let i=0; i<stops.length-1; i++) {
      if (!matches(stops[i],scope.pickup) || (i>0 && !input.waypoints?.[i-1].allowsPickup)) continue;
      for (let j=i+1; j<stops.length; j++) {
        if (!matches(stops[j],scope.dropoff) || (j<stops.length-1 && !input.waypoints?.[j-1].allowsDropoff)) continue;
        return {pickup:{legIndex:i,fraction:'0.000000000'},dropoff:{legIndex:j-1,fraction:'1.000000000'}};
      }
    }
    throw new BadRequestException('Vui lòng chọn đúng điểm đón và trả đã công bố trên tuyến định kỳ.');
  }
  const geometry = template.prepared.route.legs.map(leg => ({type:'LineString',coordinates:leg.points.map(p => [p.longitude,p.latitude])}));
  const [row] = await manager.query(`WITH routes AS (
    SELECT ordinality-1 AS idx,ST_SetSRID(ST_GeomFromGeoJSON(value::text),4326) AS geom
    FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY
  ), pickups AS (
    SELECT idx,ST_LineLocatePoint(geom,ST_SetSRID(ST_Point($2,$3),4326)) AS fraction,
      ST_Distance(geom::geography,ST_SetSRID(ST_Point($2,$3),4326)::geography) AS distance
    FROM routes WHERE ST_DWithin(geom::geography,ST_SetSRID(ST_Point($2,$3),4326)::geography,$6)
  ), dropoffs AS (
    SELECT idx,ST_LineLocatePoint(geom,ST_SetSRID(ST_Point($4,$5),4326)) AS fraction,
      ST_Distance(geom::geography,ST_SetSRID(ST_Point($4,$5),4326)::geography) AS distance
    FROM routes WHERE ST_DWithin(geom::geography,ST_SetSRID(ST_Point($4,$5),4326)::geography,$6)
  ) SELECT p.idx AS pickup_idx,p.fraction AS pickup_fraction,d.idx AS dropoff_idx,d.fraction AS dropoff_fraction
    FROM pickups p CROSS JOIN dropoffs d WHERE p.idx<d.idx OR (p.idx=d.idx AND p.fraction<d.fraction)
    ORDER BY p.distance+d.distance,p.idx,p.fraction,d.idx,d.fraction LIMIT 1`,
    [JSON.stringify(geometry),scope.pickup.longitude,scope.pickup.latitude,scope.dropoff.longitude,scope.dropoff.latitude,Math.min(radius,5000)]);
  if (!row) throw new BadRequestException('Chặng đăng ký không khớp thứ tự tuyến định kỳ.');
  return {pickup:{legIndex:Number(row.pickup_idx),fraction:Number(row.pickup_fraction).toFixed(9)},
    dropoff:{legIndex:Number(row.dropoff_idx),fraction:Number(row.dropoff_fraction).toFixed(9)}};
}
