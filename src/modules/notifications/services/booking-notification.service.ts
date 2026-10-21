import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { BOOKING_EVENTS } from '../../bookings/events/booking-event.constants';
import { BookingNotificationWork } from '../../bookings/events/booking-notification-work';
import { BookingRejectionReason } from '../../bookings/enums/booking-rejection-reason.enum';
import { NotificationDeliveryService, NotificationMessage, CreatedNotification } from './notification-delivery.service';

@Injectable()
export class BookingNotificationService {
  constructor(private readonly delivery: NotificationDeliveryService) {}

  async persistForBoth(manager: EntityManager, work: BookingNotificationWork): Promise<CreatedNotification[]> {
    const titles: Record<string, string> = {
      [BOOKING_EVENTS.REQUESTED]: 'Yêu cầu đặt chỗ mới',
      [BOOKING_EVENTS.CONFIRMED]: 'Đặt chỗ đã được xác nhận',
      [BOOKING_EVENTS.REJECTED]: 'Yêu cầu đặt chỗ bị từ chối',
      [BOOKING_EVENTS.CANCELLED]: 'Đặt chỗ đã bị hủy',
      [BOOKING_EVENTS.EXPIRED]: 'Yêu cầu đặt chỗ đã hết hạn',
    };
    const title = titles[work.type];
    if (!title || work.passengerId === work.driverId || !work.bookingId || !work.id)
      throw new Error('Dữ liệu thông báo đặt chỗ không hợp lệ.');
    const messages: NotificationMessage[] = [];
    for (const [recipientId, role] of [[work.passengerId, 'passenger'], [work.driverId, 'driver']] as const) {
      const action = role === 'passenger' ? 'Đặt chỗ của bạn' : 'Đặt chỗ trên chuyến của bạn';
      const reason = work.rejectionReasonCode === BookingRejectionReason.DRIVER_DECLINED
        ? work.driverRejectionExplanation : work.rejectionReasonCode === BookingRejectionReason.SEATS_UNAVAILABLE
          ? 'Chặng đã hết ghế sau khi tài xế duyệt yêu cầu khác' : null;
      const body = `${action}: ${title.toLowerCase()}. Mã đặt chỗ: ${work.bookingCode}.${reason ? ` Lý do: ${reason}.` : ''}${work.estimatedTotalAmount ? ` Chi phí ước tính: ${work.estimatedTotalAmount}.` : ''}`;
      messages.push({recipientId, title, body});
    }
    return this.delivery.persist(manager, {eventId: work.id, type: work.type,
      bookingId: work.bookingId, aggregateVersion: work.transitionVersion, messages});
  }

  async pushCreated(created: CreatedNotification[]): Promise<void> {
    await this.delivery.pushCreated(created);
  }
}
