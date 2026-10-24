import { Injectable, NotFoundException } from "@nestjs/common";
import { DataSource } from "typeorm";
import { RedisService } from "../../../core/redis/redis.service";
import { SettingsService } from "../../settings/services/settings.service";
import { ActiveItineraryService } from "./active-itinerary.service";
import { ActiveTripView } from "../dto/active-trip.dto";
import { isUsable, RouteProgress } from "./route-progress.engine";
import { estimateMilestones } from "./active-trip-eta.engine";
export const positionKey = (tripId: string) => `active-trip:position:${tripId}`;
@Injectable()
export class ActiveTripQueryService {
  constructor(
    private readonly db: DataSource,
    private readonly redis: RedisService,
    private readonly settings: SettingsService,
    private readonly itinerary: ActiveItineraryService,
  ) {}
  async myActiveTrips(actorId: string): Promise<ActiveTripView[]> {
    const rows: Array<{ id: string; bookingId?: string }> = await this.db.query(
      `SELECT t.id,b.id AS "bookingId" FROM trips t
   LEFT JOIN bookings b ON b.trip_id=t.id AND b.passenger_id=$1 AND b.status='CONFIRMED'
   WHERE t.status='IN_PROGRESS' AND (t.driver_id=$1 OR b.id IS NOT NULL) ORDER BY t.actual_started_at DESC,t.id`,
      [actorId],
    );
    return Promise.all(
      rows.map((r) => this.getView(actorId, r.id, r.bookingId)),
    );
  }
  async getView(
    actorId: string,
    tripId: string,
    bookingId?: string,
  ): Promise<ActiveTripView> {
    // Authorize before fetching Redis; never leak location through a cached view.
    const [trip] = await this.db.query(
      `SELECT t.id,t.driver_id,t.status,t.actual_started_at,t.route_polyline,b.id AS booking_id,
   b.pickup_trip_leg_id,b.pickup_fraction,b.dropoff_trip_leg_id,b.dropoff_fraction
   FROM trips t LEFT JOIN bookings b ON b.trip_id=t.id AND b.passenger_id=$2 AND b.status='CONFIRMED' AND ($3::uuid IS NULL OR b.id=$3)
   WHERE t.id=$1 AND t.status='IN_PROGRESS' AND (t.driver_id=$2 OR b.id IS NOT NULL)`,
      [tripId, actorId, bookingId ?? null],
    );
    if (!trip)
      throw new NotFoundException("Không tìm thấy chuyến đang diễn ra.");
    const policy = await this.settings.getAppSettings();
    let progress: RouteProgress | null = null;
    try {
      progress = await this.redis.getJsonStrict(positionKey(tripId));
    } catch {
      /* no fallback GPS */
    }
    const legs = await this.itinerary.legs(tripId),
      all = await this.itinerary.milestones(tripId, legs);
    const usable = isUsable(progress, policy, Date.now());
    const adjusted = all.map((m) =>
      m.id === progress?.restId && progress.restArrivedAt
        ? {
            ...m,
            waitSeconds: Math.max(
              0,
              (m.waitSeconds ?? 0) -
                (Date.now() - Date.parse(progress.restArrivedAt)) / 1000,
            ),
          }
        : m,
    );
    const withEta = usable
      ? estimateMilestones(progress.routeMeters, new Date(), adjusted, legs)
      : all;
    const driver = trip.driver_id === actorId;
    const own = all.filter((m) => m.bookingId === trip.booking_id),
      pickup = own.find((m) => m.type === "PICKUP"),
      dropoff = own.find((m) => m.type === "DROPOFF");
    const etaById=new Map(withEta.map(m=>[m.id,m.eta]));
    const milestones = driver ? withEta : all
      .filter(m=>m.bookingId===trip.booking_id || (m.type==='REST' && m.routeMeters>=(pickup?.routeMeters??Infinity) && m.routeMeters<=(dropoff?.routeMeters??-Infinity) && (!usable || m.routeMeters>=progress.routeMeters-20)))
      .map(({passengerName,...m})=>({...m,eta:etaById.get(m.id)}));
    const [counts] = driver
      ? await this.db.query(
          `SELECT count(*)::int AS n FROM bookings WHERE trip_id=$1 AND status='PENDING'`,
          [tripId],
        )
      : [{ n: 0 }];
    return {
      tripId,
      viewerId: actorId,
      role: driver ? "DRIVER" : "PASSENGER",
      bookingId: driver ? undefined : trip.booking_id,
      status: trip.status,
      actualStartedAt: trip.actual_started_at,
      routePolyline: trip.route_polyline,
      position:
        progress &&
        Date.now() - new Date(progress.sampledAt).getTime() >=
          -policy.activeGpsFutureSkewSeconds * 1000 &&
        Date.now() - new Date(progress.sampledAt).getTime() <=
          policy.activeGpsMaxAgeSeconds * 1000
          ? {
              latitude: progress.latitude,
              longitude: progress.longitude,
              accuracyMeters: progress.accuracyMeters,
              sampledAt: new Date(progress.sampledAt),
              bearing: progress.bearing,
            }
          : undefined,
      positionQuality: usable
        ? "USABLE"
        : progress?.quality === "USABLE"
          ? "STALE"
          : (progress?.quality ?? "UNAVAILABLE"),
      milestones,
      pendingCount: counts.n,
      viewerPollSeconds: policy.activeViewerPollSeconds,
      uploadSeconds: policy.activeUploadSeconds,
      stationarySeconds: policy.activeStationarySeconds,
      gpsMaxAgeSeconds: policy.activeGpsMaxAgeSeconds,
      distanceToNextMeters:
        usable && milestones[0]
          ? Math.max(0, milestones[0].routeMeters - progress.routeMeters)
          : undefined,
    };
  }
}
