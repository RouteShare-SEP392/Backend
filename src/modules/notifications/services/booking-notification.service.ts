import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { Logger } from '@nestjs/common';
import { parseBookingEvent } from '../../bookings/events/booking-event.contract';
import { BOOKING_EVENTS } from '../../bookings/events/booking-event.constants';

export interface BookingPushGateway {
    sendToUsers(userIds: string[], payload: { title: string; body: string; data: Record<string, string> }): Promise<void>;
}
export class BookingNotificationService {
    private readonly logger = new Logger(BookingNotificationService.name);
    constructor(private readonly db: DataSource, private readonly push?: BookingPushGateway) { }
    async handle(input: unknown): Promise<void> {
        const e = parseBookingEvent(input), p = e.payload;
        const recipient = e.eventName === BOOKING_EVENTS.REQUESTED ? p.driverId :
            e.eventName === BOOKING_EVENTS.CANCELLED && p.actorId === p.passengerId ? p.driverId : p.passengerId;
        const titles = { [BOOKING_EVENTS.REQUESTED]: 'Có yêu cầu đặt chỗ mới', [BOOKING_EVENTS.CONFIRMED]: 'Đặt chỗ đã được xác nhận',
            [BOOKING_EVENTS.REJECTED]: 'Yêu cầu đặt chỗ bị từ chối', [BOOKING_EVENTS.CANCELLED]: 'Đặt chỗ đã bị hủy', [BOOKING_EVENTS.EXPIRED]: 'Yêu cầu đặt chỗ đã hết hạn' };
        const notification = await this.db.transaction(async (m) => {
            const receipt = await m.query(`INSERT INTO message_receipts(consumer_name,event_id) VALUES('booking.notifications.v1',$1)
        ON CONFLICT DO NOTHING RETURNING event_id`, [e.eventId]);
            if (!receipt.length)
                return null;
            const id = randomUUID();
            const title = titles[e.eventName];
            const body = `${title}. Mã đặt chỗ: ${p.bookingCode}.`;
            await m.query(`INSERT INTO notifications(id,event_id,recipient_id,notification_type,booking_id,aggregate_version,title,body)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [id, e.eventId, recipient, e.eventName, e.aggregateId, e.aggregateVersion, title, body]);
            return { id };
        });
        if (notification && this.push) {
            try {
                await this.push.sendToUsers([recipient], { title: 'RouteShare', body: 'Bạn có thông báo mới.',
                    data: { notificationId: notification.id } });
            }
            catch {
                this.logger.warn(`Không gửi được push cho sự kiện ${e.eventId}.`);
            }
        }
    }
}
