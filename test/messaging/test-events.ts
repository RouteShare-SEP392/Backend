import { randomUUID } from 'crypto';
import { BookingEventEnvelope } from '../../src/modules/bookings/events/booking-event.contract';
import { BookingStatus } from '../../src/modules/bookings/enums/booking-status.enum';
export function fixtureEvent(name = 'booking.confirmed'): BookingEventEnvelope {
    const driverId = randomUUID(), passengerId = randomUUID();
    const statuses = { requested: BookingStatus.PENDING, confirmed: BookingStatus.CONFIRMED, rejected: BookingStatus.REJECTED, cancelled: BookingStatus.CANCELLED, expired: BookingStatus.EXPIRED };
    return { eventId: randomUUID(), eventName: name, schemaVersion: 1, aggregateId: randomUUID(), aggregateVersion: 1,
        occurredAt: new Date().toISOString(), correlationId: randomUUID(), payload: { driverId, passengerId, tripId: randomUUID(),
            actorId: name === 'booking.expired' ? null : driverId, actorType: name === 'booking.expired' ? 'SYSTEM' : 'USER',
            status: statuses[name.split('.')[1]], bookingCode: 'BK001' } };
}
