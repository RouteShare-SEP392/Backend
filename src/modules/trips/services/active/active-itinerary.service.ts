import { Injectable } from "@nestjs/common";
import { DataSource, EntityManager } from "typeorm";
import { RouteLegData } from "../../engines/route-progress.engine";
import { ActiveMilestone } from "../../dto/active-trip.dto";
@Injectable()
export class ActiveItineraryService {
  constructor(private readonly db: DataSource) {}
  async legs(
    tripId: string,
    manager: EntityManager | DataSource = this.db,
  ): Promise<RouteLegData[]> {
    const rows = await manager.query(
      `SELECT l.id,l.sequence_order AS sequence,r.distance_meters AS "distanceMeters",r.duration_seconds AS "durationSeconds",ST_AsGeoJSON(r.geometry)::json AS geometry
    FROM trip_legs l JOIN trip_route_legs r ON r.id=l.route_leg_id AND r.trip_id=l.trip_id WHERE l.trip_id=$1 ORDER BY l.sequence_order`,
      [tripId],
    );
    return rows.map(
      (
        r: RouteLegData & { geometry: { coordinates: [number, number][] } },
      ) => ({ ...r, coordinates: r.geometry.coordinates }),
    );
  }
  async milestones(
    tripId: string,
    legs: RouteLegData[],
    manager: EntityManager | DataSource = this.db,
  ): Promise<ActiveMilestone[]> {
    const bookings = await manager.query(
      `SELECT b.id,b.arrived_at,
   EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='BOARD') AS boarded,
   EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='ALIGHT') AS alighted,b.pickup_trip_leg_id,b.pickup_fraction,b.dropoff_trip_leg_id,b.dropoff_fraction,
   COALESCE(ps.stop_name,b.pickup_label) AS pickup_label,COALESCE(ds.stop_name,b.dropoff_label) AS dropoff_label,b.planned_pickup_time,b.planned_dropoff_time,b.seats_booked,u.full_name,
   CASE WHEN b.published_pickup_stop_id IS NULL THEN ST_Y(b.pickup_location) ELSE ps.latitude END AS plat,CASE WHEN b.published_pickup_stop_id IS NULL THEN ST_X(b.pickup_location) ELSE ps.longitude END AS plon,CASE WHEN b.published_dropoff_stop_id IS NULL THEN ST_Y(b.dropoff_location) ELSE ds.latitude END AS dlat,CASE WHEN b.published_dropoff_stop_id IS NULL THEN ST_X(b.dropoff_location) ELSE ds.longitude END AS dlon
   FROM bookings b
   LEFT JOIN trip_stops ps ON ps.trip_id=b.trip_id AND ps.id=b.published_pickup_stop_id
   LEFT JOIN trip_stops ds ON ds.trip_id=b.trip_id AND ds.id=b.published_dropoff_stop_id JOIN users u ON u.id=b.passenger_id WHERE b.trip_id=$1 AND b.status='CONFIRMED'`,
      [tripId],
    );
    const stops = await manager.query(
      `SELECT s.id,sequence_order,stop_name,latitude,longitude,planned_arrival_time,planned_departure_time,stop_type,
   EXISTS(SELECT 1 FROM bookings b WHERE b.trip_id=s.trip_id AND b.published_pickup_stop_id=s.id
     AND b.status='PENDING' AND b.planned_pickup_time>clock_timestamp()) AS pending_pickup,
   EXISTS(SELECT 1 FROM trip_operation_events e WHERE e.trip_id=s.trip_id AND e.stop_id=s.id AND event_type='REST_DEPART') AS departed,
   (SELECT occurred_at FROM trip_operation_events e WHERE e.trip_id=s.trip_id AND e.stop_id=s.id AND event_type='REST_ARRIVE') AS rest_arrived_at
   FROM trip_stops s WHERE trip_id=$1 ORDER BY sequence_order`,
      [tripId],
    );
    const prefix = new Map<string, number>();
    let total = 0;
    for (const l of legs) {
      prefix.set(l.id, total);
      total += l.distanceMeters;
    }
    const result: ActiveMilestone[] = [];
    for (const b of bookings)
      for (const dropoff of [false, true]) {
        if (b.alighted || (!dropoff && b.boarded)) continue;
        const legId = dropoff ? b.dropoff_trip_leg_id : b.pickup_trip_leg_id,
          leg = legs.find((l) => l.id === legId);
        if (!leg) continue;
        result.push({
          id: `${b.id}:${dropoff ? "drop" : "pick"}`,
          bookingId: b.id,
          arrivedAt: !dropoff ? b.arrived_at : undefined,
          type: dropoff ? "DROPOFF" : "PICKUP",
          label: dropoff ? b.dropoff_label : b.pickup_label,
          routeMeters:
            (prefix.get(legId) ?? 0) +
            Number(dropoff ? b.dropoff_fraction : b.pickup_fraction) *
              leg.distanceMeters,
          latitude: Number(dropoff ? b.dlat : b.plat),
          longitude: Number(dropoff ? b.dlon : b.plon),
          appointment: new Date(
            dropoff ? b.planned_dropoff_time : b.planned_pickup_time,
          ),
          seats: b.seats_booked,
          passengerName: b.full_name,
        });
      }
    for (let i = 1; i < stops.length; i++) {
      const s = stops[i];
      if (s.departed) continue;
      const preceding = legs
        .filter((l) => l.sequence < Number(s.sequence_order))
        .reduce((v, l) => v + l.distanceMeters, 0);
      const last = i === stops.length - 1;
      result.push({
        id: s.id,
        pendingPickup: s.pending_pickup,
        restArrivedAt: s.rest_arrived_at
          ? new Date(s.rest_arrived_at)
          : undefined,
        restDepartureAt: s.rest_arrived_at
          ? new Date(
              new Date(s.rest_arrived_at).getTime() +
                Math.max(
                  0,
                  new Date(s.planned_departure_time).getTime() -
                    new Date(s.planned_arrival_time).getTime(),
                ),
            )
          : undefined,
        type: last ? "DESTINATION" : "REST",
        label: s.stop_name,
        routeMeters: last ? total : preceding,
        latitude: Number(s.latitude),
        longitude: Number(s.longitude),
        zeroWait: !last && !!s.planned_arrival_time && !!s.planned_departure_time && +new Date(s.planned_departure_time) === +new Date(s.planned_arrival_time),
        waitSeconds: last
          ? 0
          : Math.max(
              0,
              (new Date(s.planned_departure_time).getTime() -
                new Date(s.planned_arrival_time).getTime()) /
                1000,
            ),
      });
    }
    const priority: Record<string, number> = {
      DROPOFF: 0,
      PICKUP: 1,
      REST: 2,
      DESTINATION: 3,
    };
    return result.sort(
      (a, b) =>
        a.routeMeters - b.routeMeters ||
        priority[a.type] - priority[b.type] ||
        a.id.localeCompare(b.id),
    );
  }
}
