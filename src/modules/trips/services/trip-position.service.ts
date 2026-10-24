import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { DataSource, EntityManager } from "typeorm";
import { RedisService } from "../../../core/redis/redis.service";
import { SettingsService } from "../../settings/services/settings.service";
import { DriverPositionInput } from "../dto/active-trip.dto";
import { ActiveItineraryService } from "./active-itinerary.service";
import {
  hasPassed,
  isUsable,
  projectProgress,
  RouteProgress,
} from "./route-progress.engine";
import { positionKey } from "./active-trip-query.service";
import {
  NotificationDeliveryService,
  CreatedNotification,
} from "../../notifications/services/notification-delivery.service";
import { lifecycleNotificationId } from "./trip-no-show.service";
import { BOOKING_EVENTS } from "../../bookings/events/booking-event.constants";
import { estimateMilestones } from "./active-trip-eta.engine";
import { segmentSummary } from "../../notifications/services/notification-content";
@Injectable()
export class TripPositionService {
  constructor(
    private readonly db: DataSource,
    private readonly redis: RedisService,
    private readonly settings: SettingsService,
    private readonly itinerary: ActiveItineraryService,
    private readonly delivery: NotificationDeliveryService,
  ) {}
  async assertCanApprove(
    manager: EntityManager,
    tripId: string,
    legId: string,
    fraction: number,
  ): Promise<void> {
    const policy = await this.settings.getAppSettings();
    let p: RouteProgress | null;
    try {
      p = await this.redis.getJsonStrict(positionKey(tripId));
    } catch {
      throw new ServiceUnavailableException(
        "Cần cập nhật vị trí xe trước khi duyệt.",
      );
    }
    const [{ now }] = await manager.query("SELECT clock_timestamp() AS now");
    if (!isUsable(p, policy, new Date(now).getTime()))
      throw new ConflictException("Cần cập nhật vị trí xe trước khi duyệt.");
    const legs = await this.itinerary.legs(tripId, manager);
    let metres = 0;
    let found = false;
    for (const l of legs) {
      if (l.id === legId) {
        metres += fraction * l.distanceMeters;
        found = true;
        break;
      }
      metres += l.distanceMeters;
    }
    if (!found || p.routeMeters > metres + 20)
      throw new ConflictException(
        "Xe đã đi qua điểm đón, không thể duyệt yêu cầu.",
      );
  }
  async publish(
    driverId: string,
    tripId: string,
    input: DriverPositionInput,
  ): Promise<string> {
    const result = await this.db.transaction(async (manager) => {
      const [trip] = await manager.query(
        `SELECT id,driver_id,status FROM trips WHERE id=$1 FOR UPDATE`,
        [tripId],
      );
      if (!trip || trip.driver_id !== driverId || trip.status !== "IN_PROGRESS")
        throw new NotFoundException("Không tìm thấy chuyến đang diễn ra.");
      const [{ now }] = await manager.query("SELECT clock_timestamp() AS now");
      const clock = new Date(now);
      const policy = await this.settings.getAppSettings();
      let previous: RouteProgress | null;
      try {
        previous = await this.redis.getJsonStrict(positionKey(tripId));
      } catch {
        throw new ServiceUnavailableException(
          "Không thể cập nhật vị trí xe. Vui lòng thử lại.",
        );
      }
      if (
        previous &&
        (input.sampleSequence <= previous.sampleSequence ||
          new Date(input.sampledAt) <= new Date(previous.sampledAt))
      )
        return { quality: previous.quality, created: [] };
      if (
        previous &&
        clock.getTime() - new Date(previous.receivedAt).getTime() <
          policy.activeUploadSeconds * 1000
      )
        return { quality: previous.quality, created: [] };
      const legs = await this.itinerary.legs(tripId, manager);
      const progress = projectProgress(
        legs,
        previous,
        input,
        policy,
        clock.getTime(),
      );
      const created: CreatedNotification[] = [];
      if (isUsable(progress, policy, clock.getTime())) {
        const pending = await manager.query(
          `SELECT b.*,l.sequence_order FROM bookings b JOIN trip_legs l ON l.id=b.pickup_trip_leg_id WHERE b.trip_id=$1 AND b.status='PENDING' ORDER BY b.id FOR UPDATE OF b`,
          [tripId],
        );
        for (const booking of pending) {
          let pickupMetres = 0;
          for (const l of legs) {
            if (l.id === booking.pickup_trip_leg_id) {
              pickupMetres +=
                Number(booking.pickup_fraction) * l.distanceMeters;
              break;
            }
            pickupMetres += l.distanceMeters;
          }
          const expired = new Date(booking.planned_pickup_time) <= clock;
          if (
            !expired &&
            !hasPassed(
              progress,
              pickupMetres,
              policy.activePassedPickupMeters,
              policy,
              clock.getTime(),
            )
          )
            continue;
          const status = expired ? "EXPIRED" : "REJECTED";
          await manager.query(
            `UPDATE bookings SET status=$2,rejection_reason_code=$3,transition_version=transition_version+1 WHERE id=$1`,
            [booking.id, status, expired ? null : "PICKUP_PASSED"],
          );
          const body = `${segmentSummary(booking.pickup_label, booking.dropoff_label, booking.planned_pickup_time, booking.seats_booked)} ${expired ? "Đã quá giờ đón, yêu cầu chưa được duyệt." : "Xe đã đi qua điểm đón."}`;
          created.push(
            ...(await this.delivery.persist(manager, {
              eventId: lifecycleNotificationId(
                "booking.progress",
                `${booking.id}:${booking.transition_version + 1}`,
              ),
              type: expired ? BOOKING_EVENTS.EXPIRED : BOOKING_EVENTS.REJECTED,
              bookingId: booking.id,
              aggregateVersion: booking.transition_version + 1,
              messages: [driverId, booking.passenger_id].map((recipientId) => ({
                recipientId,
                title: expired
                  ? "Yêu cầu đặt chỗ hết hạn"
                  : "Yêu cầu không còn phù hợp",
                body,
              })),
            })),
          );
        }
      }
      if (isUsable(progress, policy, clock.getTime())) {
        const milestones = await this.itinerary.milestones(
          tripId,
          legs,
          manager,
        );
        const rest = milestones.find(
          (m) =>
            m.type === "REST" &&
            Math.abs(m.routeMeters - progress.routeMeters) <= 20,
        );
        if (rest) {
          progress.restId = rest.id;
          progress.restArrivedAt =
            previous?.restId === rest.id
              ? previous.restArrivedAt
              : clock.toISOString();
        }
        const timed = estimateMilestones(
          progress.routeMeters,
          clock,
          milestones.map((m) =>
            m.id === progress.restId
              ? {
                  ...m,
                  waitSeconds: Math.max(
                    0,
                    (m.waitSeconds ?? 0) -
                      (clock.getTime() - Date.parse(progress.restArrivedAt!)) /
                        1000,
                  ),
                }
              : m,
          ),
          legs,
        );
        for (const point of timed)
          if (
            point.type === "PICKUP" &&
            point.bookingId &&
            point.appointment &&
            point.eta.getTime() >=
              new Date(point.appointment).getTime() + 15 * 60000
          )
            await manager.query(
              `UPDATE bookings SET late_cancellation_eligible_at=COALESCE(late_cancellation_eligible_at,$2) WHERE id=$1 AND status='CONFIRMED'`,
              [point.bookingId, clock],
            );
      }
      try {
        await this.redis.setJsonStrict(
          positionKey(tripId),
          progress,
          Math.max(120, policy.activeGpsMaxAgeSeconds * 4),
        );
      } catch {
        throw new ServiceUnavailableException(
          "Không thể lưu vị trí xe. Vui lòng thử lại.",
        );
      }
      return { quality: progress.quality, created };
    });
    if (result.created.length) await this.delivery.pushCreated(result.created);
    return result.quality;
  }
}
