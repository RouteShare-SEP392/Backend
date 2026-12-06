import { closeBookingChat } from '../../../chat/services/booking-chat-lifecycle';
import { terminateRecurringPriority } from "../recurring/recurring-priority-notifications";
import { lifecycleNotificationId } from "../../../notifications/utils/lifecycle-notification-id";
import { compactLabel, segmentSummary, vietnamNotificationTime } from '../../../notifications/services/notification-content';
import { VerificationStatus } from '../../../../common/enums/verification-status.enum';
import { Injectable, Logger } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { Trip } from '../../entities/trip.entity';
import { TripStatus } from '../../enums/trip-status.enum';
import { Booking } from '../../../bookings/entities/booking.entity';
import { BookingStatus } from '../../../bookings/enums/booking-status.enum';
import { BOOKING_EVENTS } from '../../../bookings/events/booking-event.constants';
import { DriverViolationService } from '../../../drivers/services/driver-violation.service';
import {
  NotificationDeliveryService,
  CreatedNotification,
} from '../../../notifications/services/notification-delivery.service';
import { TripExpiredEvent } from '../../events/trip-expired.event';
import { TripNoShowDetectedEvent } from '../../events/trip-no-show.event';
import { TRIP_NO_SHOW_GRACE_MS } from '../../queues/trip-lifecycle.constants';
import { BookingWalletHoldService } from '../../../wallets/services/accounts/booking-wallet-hold.service';


@Injectable()
export class TripNoShowService {
  private readonly logger = new Logger(TripNoShowService.name);
  constructor(
    private readonly db: DataSource,
    private readonly delivery: NotificationDeliveryService,
    private readonly violations: DriverViolationService,
    private readonly walletHolds?: BookingWalletHoldService,
  ) {}

  async check(tripId: string): Promise<void> {
    const created = await this.db.transaction(async (manager) => {
      const trip = await manager.findOne(Trip, {
        where: { id: tripId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!trip || trip.status !== TripStatus.PUBLISHED) return [];
      const [{ now }] = await manager.query('SELECT clock_timestamp() AS now');
      const clock = new Date(now);
      if (
        clock.getTime() <
        trip.departureTime.getTime() + TRIP_NO_SHOW_GRACE_MS
      )
        return [];
      // All commands acquire the trip lock first; lock booking rows in stable order afterwards.
      const bookings = await manager.find(Booking, {
        where: {
          tripId,
          status: In([BookingStatus.PENDING, BookingStatus.CONFIRMED]),
        },
        order: { id: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      const confirmed = bookings.filter(
        (booking) => booking.status === BookingStatus.CONFIRMED,
      );
      const noShow = confirmed.length > 0;
      if (noShow) {
        await this.violations.recordNoShow(
          manager,
          new TripNoShowDetectedEvent(
            trip.id,
            trip.driverId,
            confirmed.map((booking) => booking.id),
            [...new Set(confirmed.map((booking) => booking.passengerId))],
          ),
        );
        trip.status = TripStatus.CANCELLED;
        trip.cancellationReason = 'DRIVER_NO_SHOW';
        trip.cancelledBy = null;
      } else {
        await this.violations.recordExpiry(
          manager,
          new TripExpiredEvent(trip.id, trip.driverId, trip.departureTime),
        );
        trip.status = TripStatus.EXPIRED;
      }
      await manager.save(Trip, trip);
      const recurringCreated=await terminateRecurringPriority(manager,trip,this.delivery);
      const notifications: CreatedNotification[] = [...recurringCreated];
      const reason = noShow
        ? 'Tài xế không khởi hành đúng giờ'
        : 'Chuyến đi đã hết hạn do chưa khởi hành';
      for (const booking of bookings) {
        booking.status = noShow
          ? BookingStatus.CANCELLED
          : BookingStatus.EXPIRED;
        booking.transitionVersion += 1;
        if (noShow) {
          booking.cancelledAt = clock;
          booking.cancelledBy = null;
          booking.cancellationReason = reason;
        }
        await manager.save(Booking, booking);
        await this.walletHolds?.release(manager, booking.id);
        if (noShow) await closeBookingChat(manager, booking.id, clock, 'IMMEDIATE');
        const type = noShow ? BOOKING_EVENTS.CANCELLED : BOOKING_EVENTS.EXPIRED;
        notifications.push(
          ...(await this.delivery.persist(manager, {
            eventId: lifecycleNotificationId(
              type,
              `${booking.id}:${booking.transitionVersion}`,
            ),
            type,
            bookingId: booking.id,
            aggregateVersion: booking.transitionVersion,
            messages: [booking.passengerId, trip.driverId].map(
              (recipientId) => ({
                recipientId,
                title: noShow
                  ? 'Đặt chỗ đã bị hủy'
                  : 'Yêu cầu đặt chỗ đã hết hạn',
                body: `${segmentSummary(booking.pickupLabel, booking.dropoffLabel, booking.plannedPickupTime, booking.seatsBooked)} ${reason}.${recipientId === booking.passengerId ? ' Tìm chuyến thay thế trong mục Tìm chuyến.' : ''}`,
              }),
            ),
          })),
        );
      }
      const [context] = await manager.query(`SELECT
        (SELECT stop_name FROM trip_stops WHERE trip_id=$1 ORDER BY sequence_order LIMIT 1) AS origin,
        (SELECT stop_name FROM trip_stops WHERE trip_id=$1 ORDER BY sequence_order DESC LIMIT 1) AS destination,
        p.suspended_until AS "suspendedUntil", p.verification_status AS "verificationStatus"
        FROM driver_profiles p WHERE p.user_id=$2`, [trip.id, trip.driverId]);
      const route = `${compactLabel(context?.origin, 'Điểm xuất phát')} → ${compactLabel(context?.destination, 'Điểm đến')} · Khởi hành ${vietnamNotificationTime(trip.departureTime)}.`;
      const penalty = context?.verificationStatus === VerificationStatus.REJECTED
        ? 'Quyền tài xế đã bị thu hồi, cần quản trị viên xét duyệt lại.'
        : context?.suspendedUntil
          ? `Tạm khóa tạo chuyến đến ${vietnamNotificationTime(context.suspendedUntil)}.`
          : 'Hệ thống đã ghi nhận vi phạm. Xem chi tiết trong ứng dụng.';
      const type = noShow ? 'trip.no_show' : 'trip.expired';
      notifications.push(
        ...(await this.delivery.persist(manager, {
          eventId: lifecycleNotificationId(type, trip.id),
          type,
          tripId: trip.id,
          aggregateVersion: 1,
          messages: [
            {
              recipientId: trip.driverId,
              title: noShow
                ? 'Chuyến đi đã bị hủy do không khởi hành'
                : 'Chuyến đi đã hết hạn',
              body: noShow
                ? `${route} Không khởi hành đúng giờ khi đã có khách xác nhận. ${penalty}`
                : `${route} Đã quá giờ khởi hành, chưa có khách xác nhận. Không áp dụng hình phạt.`,
            },
          ],
        })),
      );
      return notifications;
    });
    // Inbox persistence is atomic with state. Phone push is best effort after commit.
    if (created.length) await this.delivery.enqueueCreated(created);
  }

  async recover(): Promise<void> {
    const trips: Array<{ id: string }> = await this.db.query(
      `SELECT id FROM trips
      WHERE status='PUBLISHED' AND departure_time <= clock_timestamp() - $1::double precision * interval '1 millisecond'
      ORDER BY departure_time,id LIMIT 100`,
      [TRIP_NO_SHOW_GRACE_MS],
    );
    let failures = 0;
    for (const trip of trips) {
      try {
        await this.check(trip.id);
      } catch (error) {
        failures++;
        this.logger.error({
          message: 'Không xử lý được chuyến quá hạn.',
          tripId: trip.id,
          errorType: error instanceof Error ? error.name : 'UnknownError',
        });
      }
    }
    if (failures)
      throw new Error(`Không xử lý được ${failures} chuyến quá hạn.`);
  }
}
