import { DataSource } from 'typeorm';
import { createHash, randomUUID } from 'crypto';
import { parseBookingEvent } from '../../bookings/events/booking-event.contract';
import { BOOKING_EVENTS } from '../../bookings/events/booking-event.constants';
import { OutboxWriter } from '../../../core/messaging/services/outbox-writer.service';
import { EventEnvelope } from '../../../core/messaging/contracts/event-envelope';
// UUIDv5: fixed application namespace, stable source identity, recipient and type.
function pushId(value: string): string {
    const namespace = Buffer.from('ac961df45bf950b1a432f668657f7baf', 'hex');
    const bytes = createHash('sha1').update(namespace).update(value).digest().subarray(0, 16);
    bytes[6] = (bytes[6] & 15) | 80;
    bytes[8] = (bytes[8] & 63) | 128;
    const h = bytes.toString('hex');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export class BookingNotificationService {
    constructor(private readonly db: DataSource) { }
    async handle(input: unknown): Promise<void> {
        const e = parseBookingEvent(input), p = e.payload;
        const recipient = e.eventName === BOOKING_EVENTS.REQUESTED ? p.driverId :
            e.eventName === BOOKING_EVENTS.CANCELLED && p.actorId === p.passengerId ? p.driverId : p.passengerId;
        const titles = { [BOOKING_EVENTS.REQUESTED]: 'Có yêu cầu đặt chỗ mới', [BOOKING_EVENTS.CONFIRMED]: 'Đặt chỗ đã được xác nhận',
            [BOOKING_EVENTS.REJECTED]: 'Yêu cầu đặt chỗ bị từ chối', [BOOKING_EVENTS.CANCELLED]: 'Đặt chỗ đã bị hủy', [BOOKING_EVENTS.EXPIRED]: 'Yêu cầu đặt chỗ đã hết hạn' };
        await this.db.transaction(async (m) => {
            const receipt = await m.query(`INSERT INTO message_receipts(consumer_name,event_id) VALUES('booking.notifications.v1',$1)
        ON CONFLICT DO NOTHING RETURNING event_id`, [e.eventId]);
            if (!receipt.length)
                return;
            const id = randomUUID();
            await m.query(`INSERT INTO notifications(id,event_id,recipient_id,notification_type,booking_id,aggregate_version,title,body)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [id, e.eventId, recipient, e.eventName, e.aggregateId, e.aggregateVersion, titles[e.eventName],
                `${titles[e.eventName]}. Mã đặt chỗ: ${p.bookingCode}.`]);
            const request: EventEnvelope = { eventId: pushId(`${e.eventId}:${recipient}:${e.eventName}`), eventName: 'notification.push_requested',
                schemaVersion: 1, aggregateId: e.aggregateId, aggregateVersion: e.aggregateVersion, occurredAt: e.occurredAt,
                correlationId: e.correlationId, payload: { notificationId: id } };
            await new OutboxWriter().append(m, request);
        });
    }
}
