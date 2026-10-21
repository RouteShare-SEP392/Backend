import { NotificationDeliveryService } from './notification-delivery.service';
import { FirebaseNotificationService } from './firebase-notification.service';

describe('NotificationDeliveryService', () => {
  const push = {sendToUsers: jest.fn()};
  const service = new NotificationDeliveryService(push as unknown as FirebaseNotificationService);

  beforeEach(() => jest.clearAllMocks());

  it('persists a trip notification once and pushes only the inserted row', async () => {
    const manager = {query: jest.fn().mockResolvedValueOnce([{id: 'new'}]).mockResolvedValueOnce([])};
    const batch = {eventId: 'event', type: 'trip.expired', tripId: 'trip', aggregateVersion: 1,
      messages: [{recipientId: 'driver', title: 'Hết hạn', body: 'Chuyến đi đã hết hạn.'}]};
    const first = await service.persist(manager as never, batch);
    const retry = await service.persist(manager as never, batch);
    expect(first).toHaveLength(1);
    expect(retry).toHaveLength(0);
    expect(manager.query.mock.calls[0][1]).toEqual(expect.arrayContaining(['event', 'driver', null, 'trip']));
    await service.pushCreated(first);
    await service.pushCreated(retry);
    expect(push.sendToUsers).toHaveBeenCalledTimes(1);
  });

  it('rejects notification with both booking and trip subjects', async () => {
    const manager = {query: jest.fn()};
    await expect(service.persist(manager as never, {eventId: 'event', type: 'x', bookingId: 'b',
      tripId: 't', aggregateVersion: 1, messages: []})).rejects.toThrow();
    expect(manager.query).not.toHaveBeenCalled();
  });
});
