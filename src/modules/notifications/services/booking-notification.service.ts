import { EntityManager } from 'typeorm';
import { BOOKING_EVENTS } from '../../bookings/events/booking-event.constants';
import { BookingNotificationWork } from '../../bookings/events/booking-notification-work';
import { NotificationDeliveryService, NotificationMessage } from './notification-delivery.service';

export class BookingNotificationService {
  constructor(private readonly delivery: NotificationDeliveryService) {}

  async persistForBoth(manager: EntityManager, work: BookingNotificationWork): Promise<Array<{id: string; recipientId: string}>> {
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
      const body = `${action}: ${title.toLowerCase()}. Mã đặt chỗ: ${work.bookingCode}.${work.estimatedTotalAmount ? ` Chi phí ước tính: ${work.estimatedTotalAmount}.` : ''}`;
      messages.push({recipientId, title, body});
    }
    return this.delivery.persist(manager, {eventId: work.id, type: work.type,
      bookingId: work.bookingId, aggregateVersion: work.transitionVersion, messages});
  }

  async pushCreated(created: Array<{id: string; recipientId: string}>): Promise<void> {
    await this.delivery.pushCreated(created);
  }
}
