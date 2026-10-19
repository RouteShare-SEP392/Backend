import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { FirebaseNotificationService } from '../services/firebase-notification.service';
import { TripDepartureReminderEvent } from '../../trips/events/trip-departure-reminder.event';
import { TripNoShowDetectedEvent } from '../../trips/events/trip-no-show.event';
import { TripExpiredEvent } from '../../trips/events/trip-expired.event';

@Injectable()
export class NotificationListener {
  private readonly logger = new Logger(NotificationListener.name);

  constructor(private readonly notificationService: FirebaseNotificationService) {}

  /**
   * 1. Nhắc nhở tài xế chuẩn bị xuất phát trước 15 phút
   */
  @OnEvent('trip.departure.reminder', { suppressErrors: false })
  async handleTripDepartureReminder(event: TripDepartureReminderEvent): Promise<void> {
    this.logger.log(`Gửi thông báo nhắc nhở khởi hành tới tài xế: ${event.driverId} (Chuyến: ${event.tripId})`);

    await this.notificationService.sendToUsers([event.driverId], {
      title: 'Chuyến đi sắp khởi hành! ⏰',
      body: 'Chuyến đi của bạn sẽ xuất phát trong 15 phút nữa. Vui lòng chuẩn bị và đón khách đúng giờ.',
      data: {
        tripId: event.tripId,
        type: 'TRIP_DEPARTURE_REMINDER',
        url: `/trips/${event.tripId}`,
      },
    });
  }

  /**
   * 2. Xử lý khi tài xế không xuất phát (No-Show có khách)
   * Thông báo tới cả Tài xế (cảnh cáo) và Hành khách (hoàn tiền)
   */
  @OnEvent('trip.no_show', { suppressErrors: false })
  async handleTripNoShow(event: TripNoShowDetectedEvent): Promise<void> {
    this.logger.warn(`Phát thông báo hủy chuyến do No-Show cho tài xế và ${event.passengerIds.length} hành khách`);

    // Gửi cảnh báo vi phạm cho Tài xế
    await this.notificationService.sendToUsers([event.driverId], {
      title: 'Chuyến đi bị hủy do quá giờ khởi hành ⚠️',
      body: 'Bạn đã không bắt đầu chuyến đi sau 15 phút kể từ giờ hẹn. Hệ thống đã ghi nhận 1 lỗi vi phạm.',
      data: {
        tripId: event.tripId,
        type: 'TRIP_NO_SHOW_DRIVER',
        url: `/trips/${event.tripId}`,
      },
    });

    // Gửi thông báo xin lỗi & hoàn tiền cho Hành khách
    if (event.passengerIds && event.passengerIds.length > 0) {
      await this.notificationService.sendToUsers(event.passengerIds, {
        title: 'Chuyến đi đã bị hủy 😔',
        body: 'Tài xế không xuất phát đúng giờ. Vui lòng tìm chuyến đi khác hoặc liên hệ hỗ trợ nếu cần.',
        data: {
          tripId: event.tripId,
          type: 'TRIP_NO_SHOW_PASSENGER',
          url: `/trips/${event.tripId}`,
        },
      });
    }
  }

  /**
   * 3. Chuyến đi hết hạn tự động (0 khách, quá 15 phút)
   */
  @OnEvent('trip.expired', { suppressErrors: false })
  async handleTripExpired(event: TripExpiredEvent): Promise<void> {
    this.logger.log(`Thông báo chuyến đi hết hạn cho tài xế: ${event.driverId}`);

    await this.notificationService.sendToUsers([event.driverId], {
      title: 'Chuyến đi đã hết hạn ℹ️',
      body: 'Chuyến đi không có hành khách và đã quá giờ khởi hành nên hệ thống đã tự động đóng.',
      data: {
        tripId: event.tripId,
        type: 'TRIP_EXPIRED',
        url: `/trips/${event.tripId}`,
      },
    });
  }
}
