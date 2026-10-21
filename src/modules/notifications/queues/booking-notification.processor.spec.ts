jest.mock('@nestjs/bullmq', () => ({
  Processor: () => () => {},
  InjectQueue: () => () => {},
  WorkerHost: class {},
}));

import { BookingNotificationProcessor } from './booking-notification.processor';

describe('BookingNotificationProcessor', () => {
  it('persists both inbox rows before attempting push', async () => {
    let committed = false;
    const persistForBoth = jest.fn(async () => [{id: 'n1', recipientId: 'passenger'},
      {id: 'n2', recipientId: 'driver'}]);
    const pushCreated = jest.fn(async () => {
      expect(committed).toBe(true);
    });
    const db = {transaction: async (callback: (manager: unknown) => Promise<unknown>) => {
      const created = await callback({});
      committed = true;
      return created;
    }};
    const processor = new BookingNotificationProcessor(db as never,
      {persistForBoth, pushCreated} as never);
    await processor.process({data: {id: 'event'}} as never);
    expect(persistForBoth).toHaveBeenCalledTimes(1);
    expect(pushCreated).toHaveBeenCalledWith([{id: 'n1', recipientId: 'passenger'},
      {id: 'n2', recipientId: 'driver'}]);
  });
});
