import { DataSource } from 'typeorm';
import { fixtureEvent } from '../../../../test/messaging/test-events';
import { BookingNotificationService } from './booking-notification.service';

describe('BookingNotificationService', () => {
  it('sends one generic push after persisting the first delivery, then skips a duplicate', async () => {
    const event = fixtureEvent();
    let receiptExists = false;
    const queries: string[] = [];
    const manager = { query: jest.fn(async (sql: string) => {
      queries.push(sql);
      if (sql.includes('INSERT INTO message_receipts')) {
        if (receiptExists) return [];
        receiptExists = true;
        return [{ event_id: event.eventId }];
      }
      return [];
    }) };
    const db = { transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager) } as unknown as DataSource;
    const sendToUsers = jest.fn(async () => {
      expect(queries.some(sql => sql.includes('INSERT INTO notifications'))).toBe(true);
    });
    const service = new BookingNotificationService(db, { sendToUsers });

    await service.handle(event);
    await service.handle(event);

    expect(queries.filter(sql => sql.includes('INSERT INTO notifications'))).toHaveLength(1);
    expect(sendToUsers).toHaveBeenCalledTimes(1);
    expect(sendToUsers).toHaveBeenCalledWith([event.payload.passengerId], expect.objectContaining({
      title: 'RouteShare', body: 'Bạn có thông báo mới.', data: { notificationId: expect.any(String) },
    }));
  });

  it('keeps successful database processing independent of Firebase failure', async () => {
    const event = fixtureEvent();
    const manager = { query: jest.fn(async (sql: string) => sql.includes('INSERT INTO message_receipts') ? [{ event_id: event.eventId }] : []) };
    const db = { transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager) } as unknown as DataSource;
    const sendToUsers = jest.fn().mockRejectedValue(new Error('FCM unavailable'));

    await expect(new BookingNotificationService(db, { sendToUsers }).handle(event)).resolves.toBeUndefined();
    expect(sendToUsers).toHaveBeenCalledTimes(1);
  });
});
