jest.mock('@nestjs/bullmq', () => ({InjectQueue: () => () => {}}));

import { BookingNotificationQueue } from './booking-notification.queue';

describe('BookingNotificationQueue', () => {
  it('uses one job identity per booking transition and does not fail the committed booking on Redis error', async () => {
    const add = jest.fn().mockRejectedValue(new Error('Redis unavailable'));
    const queue = new BookingNotificationQueue({add} as never);
    const work = {bookingId: 'booking', transitionVersion: 2};
    await expect(queue.enqueue(work as never)).resolves.toBeUndefined();
    expect(add).toHaveBeenCalledWith('deliver', work, expect.objectContaining({
      jobId: 'booking-2', attempts: 5,
    }));
  });
});
