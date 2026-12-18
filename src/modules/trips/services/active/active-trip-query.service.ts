import { positionKey } from "../../utils/trip-position-key";
import { journeyActionPolicy, passedPendingStop } from "../../engines/journey-action-policy.engine";
import { ActivePassengerContactService } from "./active-passenger-contact.service";
import { Injectable, NotFoundException } from "@nestjs/common";
import { DataSource } from "typeorm";
import { RedisService } from "../../../../core/redis/redis.service";
import { SettingsService } from "../../../settings/services/settings.service";
import { ActiveItineraryService } from "./active-itinerary.service";
import { ActiveTripView } from "../../dto/active-trip.dto";
import { isUsable, RouteProgress } from "../../engines/route-progress.engine";
import { estimateMilestones } from "../../engines/active-trip-eta.engine";
import { UNCOLLECTED_FARE_PREDICATE } from "../../../bookings/engines/uncollected-fare-predicate";
@Injectable()
export class ActiveTripQueryService {
  constructor(
    private readonly db: DataSource,
    private readonly redis: RedisService,
    private readonly settings: SettingsService,
    private readonly itinerary: ActiveItineraryService,
    private readonly contacts?: ActivePassengerContactService,
  ) {}
  async myActiveTrips(actorId: string): Promise<ActiveTripView[]> {
    const rows: Array<{ id: string; bookingId?: string }> = await this.db.query(
      `SELECT t.id,b.id AS "bookingId" FROM trips t
   LEFT JOIN bookings b ON b.trip_id=t.id AND b.passenger_id=$1 AND b.status='CONFIRMED' AND NOT EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND e.event_type='ALIGHT')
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
      `SELECT clock_timestamp() AS server_now,t.id,t.driver_id,t.status,t.actual_started_at,t.route_polyline,t.journey_fare_policy_version,v.vehicle_type,b.id AS booking_id,
   CASE WHEN t.driver_id=$2 THEN NOT EXISTS(SELECT 1 FROM booking_stop_events e JOIN bookings boarded ON boarded.id=e.booking_id WHERE boarded.trip_id=t.id AND e.event_type='BOARD') ELSE false END AS can_cancel_before_boarding,
   b.pickup_trip_leg_id,b.pickup_fraction,b.dropoff_trip_leg_id,b.dropoff_fraction,
   (SELECT e.occurred_at FROM booking_stop_events e WHERE e.booking_id=b.id AND e.event_type='BOARD') AS boarded_at
   FROM trips t LEFT JOIN vehicles v ON v.id=t.vehicle_id
   LEFT JOIN bookings b ON b.trip_id=t.id AND b.passenger_id=$2 AND b.status='CONFIRMED' AND NOT EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND e.event_type='ALIGHT') AND ($3::uuid IS NULL OR b.id=$3)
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
    const driver = trip.driver_id === actorId;
    const passedStop =
      driver &&
      usable &&
      progress.accuracyMeters <= policy.activeGpsAccuracyMeters &&
      passedPendingStop(all[0], progress, policy.activeProximityMeters);
    const adjusted = all.map((m) =>
      m.restArrivedAt
        ? {
            ...m,
            waitSeconds: Math.max(
              0,
              (m.waitSeconds ?? 0) -
                (Date.now() - new Date(m.restArrivedAt!).getTime()) / 1000,
            ),
          }
        : m,
    );
    const withEta = usable && !passedStop
      ? estimateMilestones(progress.routeMeters, new Date(), adjusted, legs)
      : all;
    const own = all.filter((m) => m.bookingId === trip.booking_id),
      pickup = own.find((m) => m.type === "PICKUP"),
      dropoff = own.find((m) => m.type === "DROPOFF");
    const bound = (id: string, f: number) => {
      let meters = 0;
      for (const l of legs) {
        if (l.id === id) return meters + f * l.distanceMeters;
        meters += l.distanceMeters;
      }
      return Infinity;
    };
    const pickupMeters =
        pickup?.routeMeters ??
        bound(trip.pickup_trip_leg_id, Number(trip.pickup_fraction)),
      dropoffMeters =
        dropoff?.routeMeters ??
        bound(trip.dropoff_trip_leg_id, Number(trip.dropoff_fraction));
    const etaById = new Map(withEta.map((m) => [m.id, m.eta]));
    const milestones = driver
      ? all.map((m) => ({ ...m, eta: etaById.get(m.id) }))
      : all
          .filter(
            (m) =>
              m.bookingId === trip.booking_id ||
              (m.type === "REST" &&
                m.routeMeters >= pickupMeters &&
                m.routeMeters <= dropoffMeters),
          )
          .map(
            ({ passengerName, passengerPhone, passengerAvatarUrl, ...m }) => ({
              ...m,
              eta: etaById.get(m.id),
            }),
          );
    if (driver && this.contacts) {
      const contacts = await this.contacts.load(
        actorId,
        tripId,
        milestones.flatMap((m) => (m.bookingId ? [m.bookingId] : [])),
      );
      for (const milestone of milestones)
        Object.assign(milestone, contacts.get(milestone.bookingId ?? ""));
    }
    const [counts] = driver
      ? await this.db.query(
          `SELECT count(*)::int AS n FROM bookings WHERE trip_id=$1 AND status='PENDING'`,
          [tripId],
        )
      : [{ n: 0 }];
    const [remainingRoute] = passedStop
      ? [{ polyline: "" }]
      : driver
      ? usable
        ? await this.db.query(
            `SELECT ST_AsEncodedPolyline(ST_MakeLine(part ORDER BY sequence_order)) AS polyline FROM (
              SELECT l.sequence_order,ST_LineSubstring(r.geometry,
                CASE WHEN l.id=$3::uuid THEN $4::double precision ELSE 0 END,1) AS part
              FROM trip_legs l JOIN trip_route_legs r ON r.id=l.route_leg_id AND r.trip_id=l.trip_id
              WHERE l.trip_id=$1 AND l.sequence_order >= $2
                AND (l.id<>$3::uuid OR $4::double precision<1)
            ) clipped`,
            [
              tripId,
              legs.find((l) => l.id === progress.routeLegId)?.sequence,
              progress.routeLegId,
              progress.fraction,
            ],
          )
        : [{ polyline: trip.route_polyline }]
      : await this.db.query(
          `SELECT ST_AsEncodedPolyline(ST_MakeLine(part ORDER BY sequence_order)) AS polyline FROM (
     SELECT l.sequence_order,ST_LineSubstring(r.geometry,
       CASE WHEN $3::uuid=l.id THEN GREATEST(s.start_fraction::double precision,$4::double precision) ELSE s.start_fraction::double precision END,
       s.end_fraction::double precision) AS part
     FROM booking_segments s JOIN trip_legs l ON l.id=s.trip_leg_id JOIN trip_route_legs r ON r.id=l.route_leg_id
     WHERE s.booking_id=$1 AND ($2::int IS NULL OR l.sequence_order>$2 OR (l.sequence_order=$2 AND s.end_fraction>$4))
    ) clipped`,
          [
            trip.booking_id,
            usable
              ? (legs.find((l) => l.id === progress.routeLegId)?.sequence ??
                null)
              : null,
            usable ? progress.routeLegId : null,
            usable ? progress.fraction : 0,
          ],
        );
    return {
      supportsDropoffSettlement: trip.journey_fare_policy_version === 2,
      uncollectedBookings:
        driver && trip.journey_fare_policy_version === 2
          ? await this.db.query(
              `SELECT b.id AS "bookingId",coalesce(nullif(u.full_name,''),'Hành khách') AS "passengerName",b.total_amount::text AS "totalAmount", b.base_amount::text AS "baseAmount", b.discount_percent::text AS "discountPercent", b.discount_amount::text AS "discountAmount", b.platform_fee::text AS "platformFee", b.driver_earnings::text AS "driverEarnings",
                b.pickup_surcharge_vnd AS "pickupSurchargeVnd",
                CASE WHEN t.wallet_fee_collection_enabled AND b.platform_fee IS NOT NULL
                  THEN (b.total_amount - round(b.platform_fee,-2))::text
                  ELSE b.driver_earnings::text END AS "driverNetAfterFeesVnd"
               FROM bookings b JOIN trips t ON t.id=b.trip_id JOIN users u ON u.id=b.passenger_id WHERE b.trip_id=$1 AND ${UNCOLLECTED_FARE_PREDICATE} ORDER BY b.completed_at,b.id`,
              [tripId],
            )
          : [],
      ...(driver
        ? journeyActionPolicy(
            milestones[0],
            progress,
            policy,
            new Date(trip.server_now ?? Date.now()),
          )
        : {}),
      tripId,
      viewerId: actorId,
      vehicleType: trip.vehicle_type ?? undefined,
      role: driver ? "DRIVER" : "PASSENGER",
      canCancelBeforeBoarding:
        driver && trip.can_cancel_before_boarding === true,
      bookingId: driver ? undefined : trip.booking_id,
      boardedAt: driver ? undefined : trip.boarded_at,
      status: trip.status,
      actualStartedAt: trip.actual_started_at,
      routePolyline: remainingRoute?.polyline ?? "",
      fullRoutePolyline: trip.route_polyline,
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
      proximityMeters: policy.activeProximityMeters,
      distanceToNextMeters:
        usable && !passedStop && milestones[0]
          ? Math.max(0, milestones[0].routeMeters - progress.routeMeters)
          : undefined,
    };
  }
}
