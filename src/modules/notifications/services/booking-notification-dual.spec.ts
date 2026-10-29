import { BookingStatus } from '../../bookings/enums/booking-status.enum';
import { BOOKING_EVENTS } from '../../bookings/events/booking-event.constants';
import { BookingNotificationService } from './booking-notification.service';
import { NotificationDeliveryService } from './notification-delivery.service';
import { Test } from '@nestjs/testing';

describe('BookingNotificationService.persistForBoth', () => {
  it('receives its delivery dependency when Nest creates the content service', async () => {
    const delivery = {persist: jest.fn(async (_manager, batch) =>
      batch.messages.map((message: {recipientId: string}) => ({id: 'notification', recipientId: message.recipientId})))};
    const module = await Test.createTestingModule({providers: [
      BookingNotificationService,
      {provide: NotificationDeliveryService, useValue: delivery},
    ]}).compile();
    try {
      const service = module.get(BookingNotificationService);
      const created = await service.persistForBoth({query: async () => [{pickupLabel: 'A, City', dropoffLabel: 'B, City', plannedPickupTime: '2026-10-22T16:47:00Z', seatsBooked: 2, passengerName: 'An'}]} as never, {
        id: 'event', bookingId: 'booking', transitionVersion: 1,
        type: BOOKING_EVENTS.REQUESTED, tripId: 'trip', passengerId: 'passenger', driverId: 'driver',
        actorId: 'passenger', status: BookingStatus.PENDING, bookingCode: 'RS123',
      });
      expect(created.map(row => row.recipientId)).toEqual(['passenger', 'driver']);
      expect(delivery.persist).toHaveBeenCalledTimes(1);
    } finally {
      await module.close();
    }
  });

  it('persists one inbox row for each stakeholder, including the actor', async () => {
    const manager = {query: jest.fn(async () => [{pickupLabel: 'A', dropoffLabel: 'B', plannedPickupTime: '2026-10-22T16:47:00Z', seatsBooked: 2, passengerName: 'An'}])};
    const delivery = {persist: jest.fn(async (_manager, batch) => batch.messages.map((message: any) => ({id: 'notification', recipientId: message.recipientId})))};
    const service = new BookingNotificationService(delivery as unknown as NotificationDeliveryService);
    const work = {id: 'event', bookingId: 'booking', transitionVersion: 1,
      type: BOOKING_EVENTS.REQUESTED, tripId: 'trip', passengerId: 'passenger', driverId: 'driver',
      actorId: 'passenger', status: BookingStatus.PENDING, bookingCode: 'RS123'};
    const created = await service.persistForBoth(manager as never, work);
    expect(created).toHaveLength(2);
    expect(delivery.persist.mock.calls[0][1]).toMatchObject({eventId: 'event', bookingId: 'booking',
      messages: [{recipientId: 'passenger'}, {recipientId: 'driver'}]});
  });

  it('explains a driver rejection to both stakeholders', async () => {
    const delivery = {persist: jest.fn(async (_manager, batch) => batch.messages)};
    const service = new BookingNotificationService(delivery as unknown as NotificationDeliveryService);
    await service.persistForBoth({query: async () => [{pickupLabel: 'A, City', dropoffLabel: 'B, City', plannedPickupTime: '2026-10-22T16:47:00Z', seatsBooked: 2, passengerName: 'An'}]} as never, {id: 'event', bookingId: 'booking', transitionVersion: 2,
      type: BOOKING_EVENTS.REJECTED, tripId: 'trip', passengerId: 'passenger', driverId: 'driver',
      actorId: 'driver', status: BookingStatus.REJECTED, bookingCode: 'RS123',
      rejectionReasonCode: 'DRIVER_DECLINED', driverRejectionExplanation: 'Không thuận tiện đón tại điểm này'} as never);
    const messages = delivery.persist.mock.calls[0][1].messages;
    expect(messages).toHaveLength(2);
    expect(messages.every((message: {body: string}) => message.body.includes('Không thuận tiện đón tại điểm này'))).toBe(true);
  });
  it('shows the saved segment and Vietnam pickup time instead of a booking code', async () => {
    const delivery = {persist: jest.fn(async (_manager, batch) => batch.messages)};
    const service = new BookingNotificationService(delivery as never);
    await service.persistForBoth({query: async () => [{pickupLabel: 'A, City', dropoffLabel: 'B, City',
      plannedPickupTime: '2026-10-22T16:47:00Z', seatsBooked: 2, passengerName: 'An'}]} as never,
      {id: 'event', bookingId: 'booking', transitionVersion: 1, type: BOOKING_EVENTS.REQUESTED,
       tripId: 'trip', passengerId: 'passenger', driverId: 'driver', actorId: 'passenger',
       status: BookingStatus.PENDING, bookingCode: 'RS123'});
    const messages = delivery.persist.mock.calls[0][1].messages;
    expect(messages[1].title).toContain('An');
    expect(messages[0].body).toContain('23:47, 22/10');
    expect(messages[0].body).toContain('A → B');
    expect(messages[0].body).not.toContain('RS123');
  });

  it.each([
    [BOOKING_EVENTS.CANCELLED, 'passenger', 'An đã hủy 2 chỗ'],
    [BOOKING_EVENTS.CANCELLED, 'driver', 'Bạn đã hủy đặt chỗ của An'],
    [BOOKING_EVENTS.EXPIRED, null, 'Yêu cầu đặt chỗ đã hết hạn'],
    [BOOKING_EVENTS.CONFIRMED, 'driver', 'Đã xác nhận 2 chỗ cho An'],
  ])('keeps role-specific context for %s by %s', async (type, actorId, title) => {
    const delivery = {persist: jest.fn(async (_manager, batch) => batch.messages)};
    const service = new BookingNotificationService(delivery as never);
    await service.persistForBoth({query: async () => [{pickupLabel: 'A, City', dropoffLabel: 'B, City',
      plannedPickupTime: '2026-10-22T19:00:00Z', seatsBooked: 2, passengerName: 'An'}]} as never,
      {id: 'event', bookingId: 'booking', transitionVersion: 2, type, tripId: 'trip',
       passengerId: 'passenger', driverId: 'driver', actorId, status: BookingStatus.CONFIRMED, bookingCode: 'RS'});
    const messages = delivery.persist.mock.calls[0][1].messages;
    expect(messages[1].title).toBe(title);
    expect(messages[0].body).toContain('02:00, 23/10');
    if (type === BOOKING_EVENTS.EXPIRED) expect(messages[0].body).toContain('chưa được duyệt');
  });

  it('does not persist content if the notification stakeholders do not match the saved booking', async () => {
    const delivery = {persist: jest.fn()};
    const service = new BookingNotificationService(delivery as never);
    await expect(service.persistForBoth({query: async () => []} as never,
      {id: 'event', bookingId: 'booking', transitionVersion: 1, type: BOOKING_EVENTS.REQUESTED,
       tripId: 'trip', passengerId: 'passenger', driverId: 'driver', actorId: 'passenger',
       status: BookingStatus.PENDING, bookingCode: 'RS'})).rejects.toThrow();
    expect(delivery.persist).not.toHaveBeenCalled();
  });

});
