import { finalZeroWait } from './journey/zero-wait';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { DataSource, EntityManager } from "typeorm";
import { RedisService } from "../../../core/redis/redis.service";
import { SettingsService } from "../../settings/services/settings.service";
import { ActiveItineraryService } from "../../trips/services/active/active-itinerary.service";
import { positionKey } from "../../trips/utils/trip-position-key";
import {
  distanceMeters,
  isUsable,
  RouteProgress,
} from "../../trips/engines/route-progress.engine";
export interface OperationBooking {
  id: string;
  trip_id: string;
  passenger_id: string;
  status: string;
  arrived_at: Date | null;
  planned_pickup_time: Date;
  pickup_label: string;
  dropoff_label: string;
  seats_booked: number;
  transition_version: number;
  pickup_trip_leg_id: string;
  dropoff_trip_leg_id: string;
  pickup_fraction: string;
  dropoff_fraction: string;
  plat: number;
  plon: number;
  dlat: number;
  dlon: number;
}
export interface OperationContext {
  booking: OperationBooking;
  trip: {
    id: string;
    driver_id: string;
    status: string;
    journey_fare_policy_version?: number;
  };
  events: Array<{ event_type: string }>;
  clock: Date;
}
@Injectable()
export class BookingOperationContextService {
  constructor(
    private readonly db: DataSource,
    private readonly redis: RedisService,
    private readonly settings: SettingsService,
    private readonly itinerary: ActiveItineraryService,
  ) {}
  async locked(
    m: EntityManager,
    actor: string,
    id: string,
    role: "DRIVER" | "PASSENGER" | "PARTY" = "DRIVER",
  ): Promise<OperationContext> {
    const [reference] = await m.query(
      "SELECT trip_id FROM bookings WHERE id=$1",
      [id],
    );
    if (!reference) throw new NotFoundException("Không tìm thấy đặt chỗ.");
    const [trip] = await m.query(
      "SELECT id,driver_id,status,journey_fare_policy_version FROM trips WHERE id=$1 FOR UPDATE",
      [reference.trip_id],
    );
    const [booking] = await m.query(
      `SELECT b.*,CASE WHEN b.published_pickup_stop_id IS NULL THEN ST_Y(b.pickup_location) ELSE ps.latitude END AS plat,CASE WHEN b.published_pickup_stop_id IS NULL THEN ST_X(b.pickup_location) ELSE ps.longitude END AS plon,
   CASE WHEN b.published_dropoff_stop_id IS NULL THEN ST_Y(b.dropoff_location) ELSE ds.latitude END AS dlat,CASE WHEN b.published_dropoff_stop_id IS NULL THEN ST_X(b.dropoff_location) ELSE ds.longitude END AS dlon FROM bookings b
   LEFT JOIN trip_stops ps ON ps.trip_id=b.trip_id AND ps.id=b.published_pickup_stop_id
   LEFT JOIN trip_stops ds ON ds.trip_id=b.trip_id AND ds.id=b.published_dropoff_stop_id WHERE b.id=$1 FOR UPDATE OF b`,
      [id],
    );
    if (
      !trip ||
      !booking ||
      (role === "PARTY"
        ? trip.driver_id !== actor && booking.passenger_id !== actor
        : role === "DRIVER"
          ? trip.driver_id !== actor
          : booking.passenger_id !== actor)
    )
      throw new NotFoundException("Không tìm thấy đặt chỗ.");
    const events = await m.query(
      "SELECT event_type FROM booking_stop_events WHERE booking_id=$1",
      [id],
    );
    const [{ now }] = await m.query("SELECT clock_timestamp() AS now");
    return { trip, booking, events, clock: new Date(now) };
  }
  assertActive(c: OperationContext): void {
    if (c.trip.status !== "IN_PROGRESS" || c.booking.status !== "CONFIRMED")
      throw new ConflictException(
        "Đặt chỗ không còn nhận thao tác trên chuyến đang chạy.",
      );
  }
  async requireNext(
    m: EntityManager,
    c: OperationContext,
    type: "PICKUP" | "DROPOFF",
  ) {
    if(c.trip.journey_fare_policy_version===2){
      await this.assertForwardPosition(m,c.trip.id,{
        tripLegId:type==="PICKUP"?c.booking.pickup_trip_leg_id:c.booking.dropoff_trip_leg_id,
        fraction:type==="PICKUP"?c.booking.pickup_fraction:c.booking.dropoff_fraction,
      });
    }
    const milestones = await this.itinerary.milestones(
      c.trip.id,
      await this.itinerary.legs(c.trip.id, m),
      m,
    );
    const next = milestones[0],
      target = milestones.find(
        (x) => x.bookingId === c.booking.id && x.type === type,
      );
    // Same route occurrence may contain multiple customers. Alightings take priority.
    if (
      !next ||
      !target ||
      Math.abs(next.routeMeters - target.routeMeters) > 1 ||
      next.type !== type
    )
      throw new ConflictException("Cần xử lý điểm trước trên lộ trình trước.");
    return finalZeroWait(milestones, target);
  }
  async assertForwardPosition(m:EntityManager,tripId:string,point:{tripLegId:string;fraction:string}):Promise<void>{
    const past=await m.query(`SELECT e.id FROM booking_stop_events e JOIN bookings b ON b.id=e.booking_id JOIN trip_legs l ON l.id=e.trip_leg_id AND l.trip_id=b.trip_id JOIN trip_legs target ON target.id=$2 AND target.trip_id=$1 WHERE b.trip_id=$1 AND l.sequence_order+e.route_fraction>target.sequence_order+$3::numeric+0.000000001 LIMIT 1`,[tripId,point.tripLegId,point.fraction]);
    if(past.length)throw new ConflictException("Điểm này nằm trước điểm đã xử lý. Không thể xác nhận lùi chặng.");
  }
  async proximity(
    m: EntityManager,
    tripId: string,
    lat: number,
    lon: number,
    legId?: string,
    fraction?: string,
    targetMeters?: number,
  ): Promise<RouteProgress> {
    const policy = await this.settings.getAppSettings();
    const [{ now }] = await m.query("SELECT clock_timestamp() AS now");
    let point: RouteProgress | null;
    try {
      point = await this.redis.getJsonStrict<RouteProgress>(
        positionKey(tripId),
      );
    } catch {
      throw new ServiceUnavailableException(
        "Chưa kiểm tra được GPS. Vui lòng thử lại.",
      );
    }
    if (
      !isUsable(point, policy, new Date(now).getTime()) ||
      point.accuracyMeters > policy.activeGpsAccuracyMeters ||
      distanceMeters(
        [point.longitude, point.latitude],
        [Number(lon), Number(lat)],
      ) > policy.activeProximityMeters
    )
      throw new ConflictException("Cần GPS mới và xe ở gần đúng điểm đã hẹn.");
    if (
      targetMeters !== undefined &&
      Math.abs(point.routeMeters - targetMeters) > policy.activeProximityMeters
    )
      throw new ConflictException(
        "Xe chưa ở đúng lượt đi qua điểm trên tuyến.",
      );
    if (legId) {
      const legs = await this.itinerary.legs(tripId, m);
      let meters = 0,
        found = false;
      for (const leg of legs) {
        if (leg.id === legId) {
          meters += Number(fraction) * leg.distanceMeters;
          found = true;
          break;
        }
        meters += leg.distanceMeters;
      }
      if (
        !found ||
        Math.abs(point.routeMeters - meters) > policy.activeProximityMeters
      )
        throw new ConflictException("Xe chưa ở đúng chặng của điểm đã hẹn.");
    }
    return point;
  }
}
