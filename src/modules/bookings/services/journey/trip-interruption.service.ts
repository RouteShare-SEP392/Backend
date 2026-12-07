import { closeBookingChat } from '../../../chat/services/booking-chat-lifecycle';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DataSource } from "typeorm";
import { RedisService } from "../../../../core/redis/redis.service";
import { BoardingCodeService } from "../boarding-code.service";
import {
  NotificationDeliveryService,
  CreatedNotification,
} from "../../../notifications/services/notification-delivery.service";
import { segmentSummary } from "../../../notifications/services/notification-content";
import { lifecycleNotificationId } from "../../../notifications/utils/lifecycle-notification-id";
import { positionKey } from "../../../trips/utils/trip-position-key";
import { isUsable, RouteProgress } from "../../../trips/engines/route-progress.engine";
import { SettingsService } from "../../../settings/services/settings.service";
import { BOOKING_EVENTS } from "../../events/booking-event.constants";
import { BookingWalletHoldService } from "../../../wallets/services/accounts/booking-wallet-hold.service";

@Injectable()
export class TripInterruptionService {
  constructor(
    private readonly db: DataSource,
    private readonly delivery: NotificationDeliveryService,
    private readonly codes: BoardingCodeService,
    private readonly redis: RedisService,
    private readonly settings?: SettingsService,
    private readonly walletHolds?: BookingWalletHoldService,
  ) {}
  async breakdown(
    actorId: string,
    tripId: string,
    explanation?: string,
  ): Promise<boolean> {
    if ((explanation?.trim().length ?? 0) > 200)
      throw new BadRequestException("Ghi chú tối đa 200 ký tự.");
    const result = await this.db.transaction(async (m) => {
      const [trip] = await m.query(
        "SELECT * FROM trips WHERE id=$1 FOR UPDATE",
        [tripId],
      );
      if (!trip || trip.driver_id !== actorId)
        throw new NotFoundException("Không tìm thấy chuyến đi.");
      if (
        trip.status === "CANCELLED" &&
        trip.cancellation_reason === "VEHICLE_BREAKDOWN"
      )
        return { ids: [], notices: [] };
      if (
        trip.status !== "IN_PROGRESS" ||
        trip.journey_fare_policy_version !== 2
      )
        throw new ConflictException("Chuyến không nhận thao tác này.");
      const rows = await m.query(
        `SELECT b.*,EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='BOARD') AS boarded,EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='ALIGHT') AS alighted FROM bookings b WHERE trip_id=$1 ORDER BY id FOR UPDATE`,
        [tripId],
      );
      let p: RouteProgress | null = null;
      try {
        p = await this.redis.getJsonStrict<RouteProgress>(positionKey(tripId));
      } catch {
        /* termination must remain possible without Redis */
      }
      // Preserve a sample only when bounded and explicitly usable; evidence is not a fabricated final route point.
      const [{ now }] = await m.query("SELECT clock_timestamp() AS now");
      const policy = this.settings
        ? await this.settings.getAppSettings()
        : null;
      const hasPoint =
        policy &&
        isUsable(p, policy, new Date(now).getTime()) &&
        p.accuracyMeters <= policy.activeGpsAccuracyMeters &&
        Number.isFinite(p.latitude) &&
        Number.isFinite(p.longitude);
      await m.query(
        `INSERT INTO trip_interruptions(trip_id,created_by,reason,explanation,location) VALUES($1,$2,'VEHICLE_BREAKDOWN',$3,CASE WHEN $4::double precision IS NOT NULL THEN ST_SetSRID(ST_MakePoint($4,$5),4326) ELSE NULL END)`,
        [
          tripId,
          actorId,
          explanation?.trim() || null,
          hasPoint ? p.longitude : null,
          hasPoint ? p.latitude : null,
        ],
      );
      const notices: CreatedNotification[] = [],
        ids: string[] = [];
      for (const b of rows) {
        if (b.alighted || !["PENDING", "CONFIRMED"].includes(b.status))
          continue;
        const [changed] = await m.query(
          `WITH changed AS (UPDATE bookings SET status='CANCELLED',cancellation_reason_code='VEHICLE_BREAKDOWN',cancellation_reason='Chuyến gián đoạn do xe hỏng',cancelled_at=$3,cancelled_by=$2,base_amount=0,discount_amount=0,total_amount=0,platform_fee=0,driver_earnings=0,fare_status='FINALIZED',no_payment_reason='BREAKDOWN',transition_version=transition_version+1 WHERE id=$1 RETURNING *) SELECT * FROM changed`,
          [b.id, actorId, now],
        );
        ids.push(b.id);
        await this.walletHolds?.release(m, b.id);
        await closeBookingChat(m, b.id, new Date(now), b.boarded ? 'GRACE' : 'IMMEDIATE');
        notices.push(
          ...(await this.delivery.persist(m, {
            eventId: lifecycleNotificationId(
              BOOKING_EVENTS.CANCELLED,
              `breakdown:${b.id}`,
            ),
            type: BOOKING_EVENTS.CANCELLED,
            bookingId: b.id,
            aggregateVersion: changed.transition_version,
            messages: [actorId, b.passenger_id].map((recipientId) => ({
              recipientId,
              title: "Chuyến bị gián đoạn",
              body: `${segmentSummary(b.pickup_label, b.dropoff_label, b.planned_pickup_time, b.seats_booked)} Xe hỏng. Không cần thanh toán.`,
            })),
          })),
        );
      }
      await m.query(
        "UPDATE trips SET status='CANCELLED',cancellation_reason='VEHICLE_BREAKDOWN',cancelled_by=$2,actual_completed_at=$3 WHERE id=$1",
        [tripId, actorId, now],
      );
      await m.query(
        "UPDATE booking_early_dropoff_quotes SET superseded_at=clock_timestamp() WHERE trip_id=$1 AND completed_at IS NULL AND superseded_at IS NULL",
        [tripId],
      );
      notices.push(
        ...(await this.delivery.persist(m, {
          eventId: lifecycleNotificationId("trip.interrupted", tripId),
          type: "trip.interrupted",
          tripId,
          aggregateVersion: 1,
          messages: [
            {
              recipientId: actorId,
              title: "Chuyến bị gián đoạn",
              body: "Đã kết thúc chuyến do xe hỏng.",
            },
          ],
        })),
      );
      return { ids, notices };
    });
    for (const id of result.ids) await this.codes.invalidate(id);
    await this.delivery.enqueueCreated(result.notices);
    return true;
  }
}
