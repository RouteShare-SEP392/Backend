import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { DataSource, EntityManager } from "typeorm";
import { RedisService } from "../../../core/redis/redis.service";
import { SettingsService } from "../../settings/services/settings.service";
import { ActiveItineraryService } from "../../trips/services/active-itinerary.service";
import { positionKey } from "../../trips/services/active-trip-query.service";
import {
  distanceMeters,
  isUsable,
  RouteProgress,
} from "../../trips/services/route-progress.engine";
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
  trip: { id: string; driver_id: string; status: string };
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
    role: "DRIVER" | "PASSENGER" = "DRIVER",
  ): Promise<OperationContext> {
    const [reference] = await m.query(
      "SELECT trip_id FROM bookings WHERE id=$1",
      [id],
    );
    if (!reference) throw new NotFoundException("Không tìm thấy đặt chỗ.");
    const [trip] = await m.query(
      "SELECT id,driver_id,status FROM trips WHERE id=$1 FOR UPDATE",
      [reference.trip_id],
    );
    const [booking] = await m.query(
      `SELECT b.*,ST_Y(pickup_location) AS plat,ST_X(pickup_location) AS plon,
   ST_Y(dropoff_location) AS dlat,ST_X(dropoff_location) AS dlon FROM bookings b WHERE id=$1 FOR UPDATE`,
      [id],
    );
    if (
      !trip ||
      !booking ||
      (role === "DRIVER"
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
  ): Promise<void> {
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
