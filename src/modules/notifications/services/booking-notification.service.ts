import { segmentSummary, compactLabel } from "./notification-content";
import { Injectable } from "@nestjs/common";
import { EntityManager } from "typeorm";
import { BOOKING_EVENTS } from "../../bookings/events/booking-event.constants";
import { BookingNotificationWork } from "../../bookings/events/booking-notification-work";
import { TripStatus } from "../../trips/enums/trip-status.enum";
import { BookingRejectionReason } from "../../bookings/enums/booking-rejection-reason.enum";
import { formatRecordedVnd } from "../../bookings/engines/finalized-fare.engine";
import {
  NotificationDeliveryService,
  NotificationMessage,
  CreatedNotification,
} from "./notification-delivery.service";

@Injectable()
export class BookingNotificationService {
  constructor(private readonly delivery: NotificationDeliveryService) {}

  async persistForBoth(
    manager: EntityManager,
    work: BookingNotificationWork,
  ): Promise<CreatedNotification[]> {
    if (
      work.passengerId === work.driverId ||
      !work.bookingId ||
      !work.id
    )
      throw new Error("Dữ liệu thông báo đặt chỗ không hợp lệ.");
    // Read saved booking context within the owning transaction, scoped to both stakeholders.
    const [context] = await manager.query(
      `SELECT COALESCE(b.pickup_meeting_label, 'Điểm đón trên tuyến') AS "pickupLabel",
      b.cancellation_reason_code AS "cancellationReasonCode",b.cancellation_explanation AS "cancellationExplanation",
      COALESCE(b.dropoff_meeting_label, 'Điểm trả trên tuyến') AS "dropoffLabel", b.planned_pickup_time AS "plannedPickupTime",
      t.status AS "tripStatus", b.seats_booked AS "seatsBooked", u.full_name AS "passengerName"
      FROM bookings b JOIN trips t ON t.id=b.trip_id JOIN users u ON u.id=b.passenger_id
      WHERE b.id=$1 AND b.trip_id=$2 AND b.passenger_id=$3 AND t.driver_id=$4`,
      [work.bookingId, work.tripId, work.passengerId, work.driverId],
    );
    if (!context) throw new Error("Không tìm thấy thông tin chặng đặt chỗ.");
    const summary = segmentSummary(
      context.pickupLabel,
      context.dropoffLabel,
      context.plannedPickupTime,
      context.seatsBooked,
    );
    const name = compactLabel(context.passengerName, "Khách");
    const messages: NotificationMessage[] = [];
    for (const [recipientId, role] of [
      [work.passengerId, "passenger"],
      [work.driverId, "driver"],
    ] as const) {
      let heading: string;
      let detail = "";
      switch (work.type) {
        case BOOKING_EVENTS.REQUESTED:
          heading =
            role === "driver"
              ? `${name} muốn đặt ${context.seatsBooked} chỗ`
              : "Đã gửi yêu cầu đặt chỗ";
          detail = role === "driver" ? "Chờ bạn duyệt." : "Chờ tài xế duyệt.";
          break;
        case BOOKING_EVENTS.CONFIRMED:
          heading =
            role === "driver"
              ? `Đã xác nhận ${context.seatsBooked} chỗ cho ${name}`
              : "Tài xế đã xác nhận đặt chỗ";
          if (context.tripStatus === TripStatus.IN_PROGRESS) {
            heading =
              role === "passenger"
                ? "Đặt chỗ đã xác nhận — xe đang di chuyển"
                : heading;
            detail = "Giờ xe tới đang cập nhật. Mở chuyến để theo dõi.";
          }
          break;
        case BOOKING_EVENTS.REJECTED:
          heading = "Yêu cầu đặt chỗ bị từ chối";
          detail =
            work.rejectionReasonCode ===
            BookingRejectionReason.SEATS_UNAVAILABLE
              ? "Lý do: chặng đã hết ghế sau khi duyệt yêu cầu khác."
              : `Lý do: ${work.driverRejectionExplanation || "Tài xế không thể nhận yêu cầu này"}.`;
          break;
        case BOOKING_EVENTS.CANCELLED:
          heading =
            work.actorId === work.passengerId
              ? role === "driver"
                ? `${name} đã hủy ${context.seatsBooked} chỗ`
                : "Bạn đã hủy đặt chỗ"
              : role === "driver"
                ? `Bạn đã hủy đặt chỗ của ${name}`
                : "Tài xế đã hủy đặt chỗ";
          detail = [
            context.cancellationReasonCode === "PICKUP_DELAYED"
              ? "Đã quá giờ hẹn mà khách chưa lên xe."
              : "",
            context.cancellationExplanation
              ? `Lý do: ${context.cancellationExplanation}`
              : "",
          ]
            .filter(Boolean)
            .join(" ");
          break;
        case BOOKING_EVENTS.EXPIRED:
          heading = "Yêu cầu đặt chỗ đã hết hạn";
          detail = "Đã quá giờ đón dự kiến, yêu cầu chưa được duyệt.";
          break;
        default:
          throw new Error("Loại thông báo đặt chỗ không được hỗ trợ.");
      }
      messages.push({
        recipientId,
        title: heading,
        body: `${summary}${detail ? ` ${detail}` : ""}${role === "passenger" && work.walletReleasedVnd ? ` Đã giải phóng khoản giữ ${formatRecordedVnd(work.walletReleasedVnd)}.` : ""}`,
      });
    }
    return this.delivery.persist(manager, {
      eventId: work.id,
      type: work.type,
      bookingId: work.bookingId,
      aggregateVersion: work.transitionVersion,
      messages,
    });
  }
}
