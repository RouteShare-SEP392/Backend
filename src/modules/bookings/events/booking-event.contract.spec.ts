import { randomUUID } from 'crypto';
import { BookingStatus } from '../enums/booking-status.enum';
import { BOOKING_EVENTS } from './booking-event.constants';
import { parseBookingEvent } from './booking-event.contract';

function event(eventName: string, status: BookingStatus) {
  const driverId = randomUUID();
  return {
    eventId: randomUUID(), eventName, schemaVersion: 1,
    aggregateId: randomUUID(), aggregateVersion: 1,
    occurredAt: new Date().toISOString(), correlationId: randomUUID(),
    payload: {
      driverId, passengerId: randomUUID(), tripId: randomUUID(),
      actorId: driverId, actorType: 'USER', status, bookingCode: 'BK001',
    },
  };
}

describe('booking event contract', () => {
  it.each([
    [BOOKING_EVENTS.REQUESTED, BookingStatus.PENDING],
    [BOOKING_EVENTS.CONFIRMED, BookingStatus.CONFIRMED],
    [BOOKING_EVENTS.REJECTED, BookingStatus.REJECTED],
    [BOOKING_EVENTS.CANCELLED, BookingStatus.CANCELLED],
  ])('accepts %s with its matching status', (name, status) => {
    expect(parseBookingEvent(event(name, status)).payload.status).toBe(status);
  });
  it('rejects a status inconsistent with the event', () => {
    expect(() => parseBookingEvent(event(BOOKING_EVENTS.CONFIRMED, BookingStatus.PENDING))).toThrow();
  });
  it('accepts system expiry but rejects a missing user actor', () => {
    const input = event(BOOKING_EVENTS.EXPIRED, BookingStatus.EXPIRED);
    input.payload.actorType = 'SYSTEM';
    input.payload.actorId = null;
    expect(parseBookingEvent(input).payload.actorId).toBeNull();
    input.payload.actorType = 'USER';
    expect(() => parseBookingEvent(input)).toThrow();
  });
  it('rejects unsupported versions, events and sensitive extra fields', () => {
    const input = event(BOOKING_EVENTS.CONFIRMED, BookingStatus.CONFIRMED);
    expect(() => parseBookingEvent({ ...input, schemaVersion: 2 })).toThrow();
    expect(() => parseBookingEvent({ ...input, eventName: 'booking.unknown' })).toThrow();
    expect(() => parseBookingEvent({ ...input, payload: { ...input.payload, token: 'private' } })).toThrow();
  });
});
