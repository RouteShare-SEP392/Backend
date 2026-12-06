import { closeBookingChat } from '../../../chat/services/booking-chat-lifecycle';
import { terminateRecurringPriority, retimeRecurringPriority } from "../recurring/recurring-priority-notifications";
import { Injectable } from "@nestjs/common";
import { EntityManager } from "typeorm";
import { RedisService } from "../../../../core/redis/redis.service";
import { Trip } from "../../entities/trip.entity";
import { TripStatus } from "../../enums/trip-status.enum";
import { Booking } from "../../../bookings/entities/booking.entity";
import { BookingStatus } from "../../../bookings/enums/booking-status.enum";
import { BOOKING_EVENTS } from "../../../bookings/events/booking-event.constants";
import {
  CreatedNotification,
  NotificationDeliveryService,
} from "../../../notifications/services/notification-delivery.service";
import {
  segmentSummary,
  vietnamNotificationTime,
} from "../../../notifications/services/notification-content";
import { lifecycleNotificationId } from "../../../notifications/utils/lifecycle-notification-id";
import { BookingWalletHoldService } from "../../../wallets/services/accounts/booking-wallet-hold.service";
import { formatRecordedVnd } from "../../../bookings/engines/finalized-fare.engine";

@Injectable()
export class TripChangeEffectsService {
  constructor(
    private readonly delivery: NotificationDeliveryService,
    private readonly redis: RedisService,
    private readonly walletHolds?: BookingWalletHoldService,
  ) {}
  private async bookingNotice(
    m: EntityManager,
    trip: Trip,
    b: Booking,
    type: string,
    title: string,
    detail: string,
    passengerOnlyDetail = "",
  ): Promise<CreatedNotification[]> {
    return this.delivery.persist(m, {
      eventId: lifecycleNotificationId(type, `${b.id}:${b.transitionVersion}`),
      type,
      bookingId: b.id,
      aggregateVersion: b.transitionVersion,
      messages: [...new Set([b.passengerId, trip.driverId])].map(
        (recipientId) => ({
          recipientId,
          title,
          body: `${segmentSummary(b.pickupLabel, b.dropoffLabel, b.plannedPickupTime, b.seatsBooked)} ${detail}${recipientId === b.passengerId ? passengerOnlyDetail : ""}`,
        }),
      ),
    });
  }
  async cancelState(
    m: EntityManager,
    trip: Trip,
    bookings: Booking[],
    reason: string,
    explanation: string | undefined,
    clock: Date,
    replacementId?: string,
  ): Promise<CreatedNotification[]> {
    const created: CreatedNotification[] = [];
    trip.status = TripStatus.CANCELLED;
    trip.cancelledBy = trip.driverId;
    trip.cancellationReason = reason;
    trip.replacementTripId = replacementId;
    trip.revision = (trip.revision ?? 1) + 1;
    await m.save(Trip, trip);
      created.push(...await terminateRecurringPriority(m,trip,this.delivery));
    const cause =
      reason === "DRIVER_ROUTE_CHANGED"
        ? "Tài xế đã cập nhật tuyến đường."
        : reason === "DRIVER_SCHEDULE_CHANGED"
          ? "Tài xế đã đổi giờ vượt giới hạn cho phép."
          : "Tài xế đã hủy chuyến.";
    for (const b of bookings) {
      b.status = BookingStatus.CANCELLED;
      b.cancelledBy = trip.driverId;
      b.cancelledAt = clock;
      b.transitionVersion += 1;
      b.cancellationReasonCode = reason;
      b.cancellationReason = cause;
      b.cancellationExplanation = explanation;

      await m.save(Booking, b);
      await this.walletHolds?.release(m, b.id);
      await closeBookingChat(m, b.id, clock, 'IMMEDIATE');
      created.push(
        ...(await this.bookingNotice(
          m,
          trip,
          b,
          BOOKING_EVENTS.CANCELLED,
          "Đặt chỗ đã bị hủy",
          `${cause}${explanation ? " " + explanation : ""}${replacementId ? " Mở đặt chỗ để xem chuyến thay thế và đặt lại." : ""}`,
        )),
      );
    }
    created.push(
      ...(await this.delivery.persist(m, {
        eventId: lifecycleNotificationId(
          "trip.cancelled",
          `${trip.id}:${trip.revision}`,
        ),
        type: "trip.cancelled",
        tripId: trip.id,
        aggregateVersion: trip.revision,
        messages: [
          {
            recipientId: trip.driverId,
            title: "Đã hủy chuyến đi",
            body: `Khởi hành ${vietnamNotificationTime(trip.departureTime)} · ${bookings.length} đặt chỗ bị hủy. ${cause}${explanation ? " " + explanation : ""}`,
          },
        ],
      })),
    );
    return created;
  }
  async cleanup(bookings: Booking[]): Promise<void> {
    for (const b of bookings)
      try {
        await this.redis.evalStrict(
          'return redis.call("DEL",KEYS[1],KEYS[2])',
          [`boarding:code:${b.id}`, `boarding:attempts:${b.id}`],
          [],
        );
      } catch {
        /* Authoritative state already revokes access. */
      }
  }
  async retimeBookings(
    m: EntityManager,
    trip: Trip,
    bookings: Booking[],
    delta: number,
    clock: Date,
  ): Promise<CreatedNotification[]> {
    const created: CreatedNotification[] = [];
    created.push(...await retimeRecurringPriority(m,trip,this.delivery));
    for (const b of bookings) {
      if (
        b.status === BookingStatus.PENDING &&
        b.expiresAt &&
        b.expiresAt.getTime() <= clock.getTime()
      ) {
        b.status = BookingStatus.EXPIRED;
        b.transitionVersion += 1;
        await m.save(Booking, b);
        await this.walletHolds?.release(m, b.id);
        created.push(
          ...(await this.bookingNotice(
            m,
            trip,
            b,
            BOOKING_EVENTS.EXPIRED,
            "Yêu cầu đặt chỗ đã hết hạn",
            "Yêu cầu đã hết hạn trước khi tài xế đổi giờ.",
          )),
        );
        continue;
      }
      const old = b.plannedPickupTime;
      b.originalAcceptedPickupTime ??= old;
      b.plannedPickupTime = new Date(old.getTime() + delta);
      b.plannedDropoffTime = new Date(b.plannedDropoffTime.getTime() + delta);
      if (b.expiresAt) b.expiresAt = new Date(b.expiresAt.getTime() + delta);
      b.transitionVersion += 1;
      await m.save(Booking, b);
      const released = await this.walletHolds?.release(m, b.id, b.plannedPickupTime);
      const paymentChange = released && released > 0n
        ? ` Đã giải phóng khoản giữ ${formatRecordedVnd(released.toString())} vì tài xế đổi giờ đón sang ngày khác. Chuyến này thanh toán bằng tiền mặt.`
        : "";
      created.push(
        ...(await this.bookingNotice(
          m,
          trip,
          b,
          BOOKING_EVENTS.SCHEDULE_CHANGED,
          "Giờ đón đã thay đổi",
          `Giờ cũ ${vietnamNotificationTime(old)} → ${vietnamNotificationTime(b.plannedPickupTime)}. Bạn có thể hủy trước khi lên xe nếu không phù hợp.`,
          paymentChange,
        )),
      );
    }
    return created;
  }
}
