import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { LatLngInput } from '../../maps/dto/lat-lng.input';
import { SettingsService } from '../../settings/services/settings.service';
import { LegSpan, buildLegSpans } from '../engines/seat-capacity.engine';
import { RouteCandidatePosition } from '../../trips/services/search/trip-route-candidates.service';

export interface SelectedBookingRoute {
  tripId: string;
  pickup: LatLngInput;
  dropoff: LatLngInput;
  pickupTripLegId: string;
  pickupFraction: string;
  dropoffTripLegId: string;
  dropoffFraction: string;
}

@Injectable()
export class BookingRouteService {
  constructor(private readonly settings: SettingsService) {}

  async resolve(input: SelectedBookingRoute, manager: EntityManager): Promise<{
    pickup: RouteCandidatePosition; dropoff: RouteCandidatePosition; spans: LegSpan[];
  }> {
    const radius = Math.min((await this.settings.getAppSettings()).maxSearchRadiusMeters, 5000);
    const pickup = await this.project(input.tripId, input.pickupTripLegId, input.pickupFraction, input.pickup, radius, manager);
    const dropoff = await this.project(input.tripId, input.dropoffTripLegId, input.dropoffFraction, input.dropoff, radius, manager);
    const legs: Array<{id: string; sequence_order: number}> = await manager.query(
      'SELECT id,sequence_order FROM trip_legs WHERE trip_id=$1 ORDER BY sequence_order', [input.tripId]);
    const spans = buildLegSpans(pickup, dropoff, legs.map(l => ({id: l.id, sequenceOrder: Number(l.sequence_order)})));
    if (pickup.plannedAt >= dropoff.plannedAt) throw new BadRequestException('Thời gian đón phải trước thời gian trả.');
    return {pickup, dropoff, spans};
  }

  private async project(tripId: string, legId: string, hint: string, point: LatLngInput,
    radius: number, manager: EntityManager): Promise<RouteCandidatePosition> {
    if (!/^(?:0(?:\.\d{1,9})?|1(?:\.0{1,9})?)$/.test(hint))
      throw new BadRequestException('Vị trí trên tuyến không hợp lệ.');
    const rows = await manager.query(`
      WITH route AS (
        SELECT tl.id,tl.sequence_order,r.geometry,r.duration_seconds,s.planned_departure_time,
               ST_SetSRID(ST_Point($3,$4),4326) AS requested
        FROM trip_legs tl JOIN trip_route_legs r ON r.id=tl.route_leg_id AND r.trip_id=tl.trip_id
        JOIN trip_stops s ON s.trip_id=tl.trip_id AND s.sequence_order=tl.sequence_order
        WHERE tl.trip_id=$1 AND tl.id=$2
      ), edges AS (
        SELECT route.*,n,ST_MakeLine(ST_PointN(geometry,n),ST_PointN(geometry,n+1)) AS edge
        FROM route CROSS JOIN LATERAL generate_series(1,ST_NPoints(geometry)-1) n
      ), measured AS (
        SELECT edges.*,ST_Length(edge) AS edge_length,ST_Length(geometry) AS total_length,
          COALESCE(sum(ST_Length(edge)) OVER (ORDER BY n ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS prefix_length
        FROM edges
      ), projected AS (
        SELECT *,ST_ClosestPoint(edge,requested) AS snapped,
          round(((prefix_length+ST_LineLocatePoint(edge,requested)*edge_length)/NULLIF(total_length,0))::numeric,9) AS fraction
        FROM measured WHERE edge_length>0 AND total_length>0
      )
      SELECT id,sequence_order,fraction,ST_X(snapped) AS longitude,ST_Y(snapped) AS latitude,
        ST_Distance(requested::geography,snapped::geography) AS distance_meters,
        planned_departure_time + duration_seconds*fraction*interval '1 second' AS planned_at
      FROM projected
      WHERE ST_DWithin(requested::geography,snapped::geography,$5)
        AND abs(fraction-$6::numeric)<=0.02
      ORDER BY abs(fraction-$6::numeric),distance_meters LIMIT 1`,
      [tripId, legId, point.longitude, point.latitude, radius, hint]);
    if (!rows.length) throw new BadRequestException('Điểm đón hoặc trả không còn khớp tuyến đã chọn.');
    const row = rows[0];
    return {tripLegId: row.id, sequenceOrder: Number(row.sequence_order), fraction: Number(row.fraction).toFixed(9),
      longitude: Number(row.longitude), latitude: Number(row.latitude), distanceMeters: Number(row.distance_meters),
      plannedAt: new Date(row.planned_at)};
  }
}
