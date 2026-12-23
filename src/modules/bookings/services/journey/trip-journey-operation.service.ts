import { passZeroWait } from './zero-wait';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DataSource } from "typeorm";
import { BookingOperationContextService } from "../booking-operation-context.service";
import { ActiveItineraryService } from "../../../trips/services/active/active-itinerary.service";
import { FinalizedFareService } from "../finalized-fare.service";
import {
  NotificationDeliveryService,
  CreatedNotification,
} from "../../../notifications/services/notification-delivery.service";
import { lifecycleNotificationId } from "../../../notifications/utils/lifecycle-notification-id";
import { BOOKING_EVENTS } from "../../events/booking-event.constants";
import { segmentSummary } from "../../../notifications/services/notification-content";
import { BoardingCodeService } from "../boarding-code.service";
import { UNCOLLECTED_FARE_PREDICATE } from "../../engines/uncollected-fare-predicate";

const RECURRING_COMPLETION_REMINDER = "recurring.publication.after_completion";

@Injectable()
export class TripJourneyOperationService {
  constructor(
    private readonly db: DataSource,
    private readonly context: BookingOperationContextService,
    private readonly itinerary: ActiveItineraryService,
    private readonly fares: FinalizedFareService,
    private readonly delivery: NotificationDeliveryService,
    private readonly codes: BoardingCodeService,
  ) {}
  async rest(
    actor: string,
    tripId: string,
    stopId: string,
    depart: boolean,
  ): Promise<boolean> {
    await this.db.transaction(async (m) => {
      const [trip] = await m.query(
        "SELECT * FROM trips WHERE id=$1 FOR UPDATE",
        [tripId],
      );
      if (!trip || trip.driver_id !== actor)
        throw new NotFoundException("Không tìm thấy chuyến đi.");
      const type = depart ? "REST_DEPART" : "REST_ARRIVE";
      if (
        (
          await m.query(
            "SELECT 1 FROM trip_operation_events WHERE trip_id=$1 AND stop_id=$2 AND event_type=$3",
            [tripId, stopId, type],
          )
        ).length
      )
        return;
      if (trip.status !== "IN_PROGRESS")
        throw new ConflictException("Chuyến không đang diễn ra.");
      const milestones = await this.itinerary.milestones(
        tripId,
        await this.itinerary.legs(tripId, m),
        m,
      );
      const next = milestones[0];
      if (!next || next.id !== stopId || next.type !== "REST")
        throw new ConflictException("Cần xử lý điểm trước trên lộ trình.");
      await this.context.proximity(
        m,
        tripId,
        next.latitude,
        next.longitude,
        undefined,
        undefined,
        next.routeMeters,
      );
      const [{ now }] = await m.query("SELECT clock_timestamp() AS now");
      if (next.waitSeconds === 0) {
        if (next.pendingPickup) throw new ConflictException("Còn yêu cầu đón khách chờ duyệt tại điểm này.");
        if (depart && !next.restArrivedAt) throw new ConflictException("Chưa xác nhận đến điểm dừng.");
        await passZeroWait(m, tripId, actor, next, now);
        return;
      }
      if (
        depart &&
        (!next.restArrivedAt ||
          new Date(now).getTime() <
            new Date(next.restArrivedAt).getTime() +
              (next.waitSeconds ?? 0) * 1000)
      )
        throw new ConflictException("Chưa hết thời gian dừng đã đăng.");
      await m.query(
        "INSERT INTO trip_operation_events(trip_id,stop_id,event_type,occurred_at,created_by) VALUES($1,$2,$3,$4,$5)",
        [tripId, stopId, type, now, actor],
      );
    });
    return true;
  }
  async complete(actor: string, tripId: string): Promise<boolean> {
    let notices: CreatedNotification[] = [];
    let ids: string[] = [];
    await this.db.transaction(async (m) => {
      const [trip] = await m.query(
        "SELECT * FROM trips WHERE id=$1 FOR UPDATE",
        [tripId],
      );
      if (!trip || trip.driver_id !== actor)
        throw new NotFoundException("Không tìm thấy chuyến đi.");
      if (trip.status === "COMPLETED") return;
      if (trip.status !== "IN_PROGRESS")
        throw new ConflictException("Chuyến không đang diễn ra.");
      const next = (
        await this.itinerary.milestones(
          tripId,
          await this.itinerary.legs(tripId, m),
          m,
        )
      )[0];
      if (!next || next.type !== "DESTINATION")
        throw new ConflictException(
          "Cần hoàn tất các điểm đón/trả/dừng trước.",
        );
      const unresolved = await m.query(
        `SELECT b.id FROM bookings b WHERE b.trip_id=$1 AND b.status='CONFIRMED' AND NOT EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='ALIGHT')`,
        [tripId],
      );
      if (unresolved.length)
        throw new ConflictException("Vẫn còn khách chưa được xử lý đón/trả.");
      if (trip.journey_fare_policy_version === 2) {
        const pendingFares = await m.query(
          `SELECT b.id FROM bookings b WHERE trip_id=$1 AND EXISTS(SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id AND event_type='ALIGHT') AND (b.fare_status<>'FINALIZED' OR b.status<>'COMPLETED')`,
          [tripId],
        );
        if (pendingFares.length)
          throw new ConflictException(
            "Có chặng chưa chốt chi phí. Vui lòng tải lại.",
          );
        // Receipt confirmation takes the same trip lock before recording payment and fees.
        const [uncollectedFare] = await m.query(
          `SELECT b.id FROM bookings b WHERE b.trip_id=$1 AND ${UNCOLLECTED_FARE_PREDICATE} LIMIT 1`,
          [tripId],
        );
        if (uncollectedFare)
          throw new ConflictException(
            "Xác nhận đã thu các khoản còn lại trước khi kết thúc chuyến.",
          );
      }
      await this.context.proximity(
        m,
        tripId,
        next.latitude,
        next.longitude,
        undefined,
        undefined,
        next.routeMeters,
      );
      const [{ now }] = await m.query("SELECT clock_timestamp() AS now");
      const participants: Array<{ id: string; passenger_id: string }> =
        await m.query(
          `SELECT b.id,b.passenger_id FROM bookings b WHERE trip_id=$1 AND (status='CONFIRMED' OR ($2::boolean AND status='COMPLETED'))`,
          [tripId, trip.journey_fare_policy_version === 2],
        );
      if (trip.journey_fare_policy_version !== 2)
        await this.fares.finalize(
          m,
          tripId,
          new Date(now),
          trip.platform_fee_percent_snapshot ?? null,
        );
      await m.query(
        "UPDATE trips SET status='COMPLETED',actual_completed_at=$2 WHERE id=$1",
        [tripId, now],
      );
      // Remaining requests are historical, not actionable, once the trip terminates.
      const expired = await m.query(
        "WITH changed AS (UPDATE bookings SET status='EXPIRED',transition_version=transition_version+1 WHERE trip_id=$1 AND status='PENDING' RETURNING *) SELECT * FROM changed",
        [tripId],
      );
      for (const b of expired)
        notices.push(
          ...(await this.delivery.persist(m, {
            eventId: lifecycleNotificationId(
              BOOKING_EVENTS.EXPIRED,
              `complete:${b.id}`,
            ),
            type: BOOKING_EVENTS.EXPIRED,
            bookingId: b.id,
            aggregateVersion: b.transition_version,
            messages: [b.passenger_id, actor].map((recipientId) => ({
              recipientId,
              title:
                recipientId === actor
                  ? "Yêu cầu còn chờ đã đóng"
                  : "Yêu cầu đặt chỗ đã hết hạn",
              body: `${segmentSummary(b.pickup_label, b.dropoff_label, b.planned_pickup_time, b.seats_booked)} Chuyến đi đã kết thúc trước khi yêu cầu được duyệt.`,
            })),
          })),
        );
      const completed = await m.query(
        `WITH changed AS (UPDATE bookings SET transition_version=transition_version+1 WHERE trip_id=$1 AND status='COMPLETED' AND $2::boolean RETURNING *) SELECT * FROM changed`,
        [tripId, trip.journey_fare_policy_version !== 2],
      );
      for (const b of completed)
        notices.push(
          ...(await this.delivery.persist(m, {
            eventId: lifecycleNotificationId(BOOKING_EVENTS.COMPLETED, b.id),
            type: BOOKING_EVENTS.COMPLETED,
            bookingId: b.id,
            aggregateVersion: b.transition_version,
            messages: [b.passenger_id, actor].map((recipientId) => ({
              recipientId,
              title:
                recipientId === actor
                  ? "Đã chốt chi phí chặng của khách"
                  : "Chặng đi đã hoàn thành",
              body: `${segmentSummary(b.pickup_label, b.dropoff_label, b.planned_pickup_time, b.seats_booked)} Chi phí đã chốt: ${b.total_amount} đ. Chưa xác nhận thanh toán.`,
            })),
          })),
        );
      for (const p of participants)
        await m.query(
          "INSERT INTO review_invitations(booking_id,recipient_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
          [p.id, actor],
        );
      ids = participants.map((p) => p.id);
      notices.push(
        ...(await this.delivery.persist(m, {
          eventId: lifecycleNotificationId("trip.completed", tripId),
          type: "trip.completed",
          tripId,
          aggregateVersion: 1,
          messages: [
            {
              recipientId: actor,
              title: "Đã kết thúc chuyến đi",
              body: "Chuyến đi đã kết thúc. Bạn có thể đánh giá riêng từng khách đã đi.",
            },
          ],
        })),
      );
      const [recurringReminder] = await m.query(
        `SELECT t.owner_id AS "ownerId"
         FROM recurring_trip_occurrences completed
         JOIN recurring_trip_templates t ON t.id = completed.template_id
         WHERE completed.current_trip_id = $1
           AND t.owner_id = $2
           AND t.archived_at IS NULL
           AND t.publication_mode = 'REMINDER_ONLY'
           AND NOT EXISTS (
             SELECT 1
             FROM recurring_trip_occurrences upcoming
             JOIN trips next_trip ON next_trip.id = upcoming.current_trip_id
             WHERE upcoming.template_id = t.id
               AND next_trip.status = 'PUBLISHED'
               AND next_trip.departure_time > $3
           )`,
        [tripId, actor, now],
      );
      if (recurringReminder) {
        notices.push(
          ...(await this.delivery.persist(m, {
            eventId: lifecycleNotificationId(RECURRING_COMPLETION_REMINDER, tripId),
            type: RECURRING_COMPLETION_REMINDER,
            recurringManagementId: actor,
            aggregateVersion: 1,
            messages: [{
              recipientId: actor,
              title: "Chưa có chuyến định kỳ tiếp theo",
              body: "Mở Chuyến định kỳ để xem lịch và đăng chuyến tiếp theo.",
            }],
          })),
        );
      }
    });
    for (const id of ids) await this.codes.invalidate(id);
    await this.delivery.enqueueCreated(notices);
    return true;
  }
}
