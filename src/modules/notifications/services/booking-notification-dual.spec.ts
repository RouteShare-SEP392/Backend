import { BookingStatus } from '../../bookings/enums/booking-status.enum';
import { BOOKING_EVENTS } from '../../bookings/events/booking-event.constants';
import { BookingNotificationService } from './booking-notification.service';
import { NotificationDeliveryService } from './notification-delivery.service';

describe('BookingNotificationService.persistForBoth', () => {
  it('persists one inbox row for each stakeholder, including the actor', async () => {
    const manager = {query: jest.fn(async () => [{id: 'notification'}])};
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
});
