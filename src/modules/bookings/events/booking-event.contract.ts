import * as Joi from 'joi';
import { EventEnvelope, PermanentMessageError, parseEnvelope } from '../../../core/messaging/contracts/event-envelope';
import { BookingStatus } from '../enums/booking-status.enum';
import { BOOKING_EVENTS } from './booking-event.constants';

const EVENT_STATUS = {
    [BOOKING_EVENTS.REQUESTED]: BookingStatus.PENDING,
    [BOOKING_EVENTS.CONFIRMED]: BookingStatus.CONFIRMED,
    [BOOKING_EVENTS.REJECTED]: BookingStatus.REJECTED,
    [BOOKING_EVENTS.CANCELLED]: BookingStatus.CANCELLED,
    [BOOKING_EVENTS.EXPIRED]: BookingStatus.EXPIRED,
} as const;
const uuid = () => Joi.string().guid({ version: ['uuidv4', 'uuidv5'] }).required();
export interface BookingEventEnvelope extends EventEnvelope {
    payload: {
        tripId: string;
        passengerId: string;
        driverId: string;
        actorId: string | null;
        actorType: 'USER' | 'SYSTEM';
        status: BookingStatus;
        bookingCode: string;
    };
}
export function parseBookingEvent(input: unknown): BookingEventEnvelope {
    const event = parseEnvelope(input);
    const expected = EVENT_STATUS[event.eventName];
    if (!expected)
        throw new PermanentMessageError('Loại sự kiện không được hỗ trợ.');
    const result = Joi.object({ tripId: uuid(), passengerId: uuid(), driverId: uuid(),
        actorType: Joi.valid('USER', 'SYSTEM').required(),
        actorId: Joi.when('actorType', { is: 'SYSTEM', then: Joi.valid(null).required(), otherwise: uuid() }),
        status: Joi.valid(expected).required(), bookingCode: Joi.string().min(1).max(64).required(),
    }).unknown(false).validate(event.payload, { convert: false });
    if (result.error || (event.payload.actorType === 'SYSTEM' && event.eventName !== BOOKING_EVENTS.EXPIRED))
        throw new PermanentMessageError('Dữ liệu sự kiện không hợp lệ.');
    const p = result.value;
    if (p.actorType === 'USER' && p.actorId !== p.driverId && p.actorId !== p.passengerId)
        throw new PermanentMessageError('Người thực hiện không hợp lệ.');
    return event as BookingEventEnvelope;
}
