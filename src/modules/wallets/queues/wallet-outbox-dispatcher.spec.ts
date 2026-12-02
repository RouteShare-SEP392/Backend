import type { DataSource } from 'typeorm';
import { WalletOutboxDispatcher } from './wallet-outbox-dispatcher';

const event = {
  event_id: 'booking-fee:b',
  event_type: 'BOOKING_WALLET_FEE_RECORDED',
  payload: { bookingId: 'b' },
};

it('marks publication only after Redis accepts the event', async () => {
  const query = jest
    .fn()
    .mockResolvedValueOnce([event])
    .mockResolvedValueOnce([]);
  const publish = jest.fn().mockResolvedValue('1-0');
  const dispatcher = new WalletOutboxDispatcher(
    { query } as unknown as DataSource,
    { publish } as never,
  );
  await dispatcher.dispatch();
  expect(query.mock.calls[0][0]).toContain('SKIP LOCKED');
  expect(publish).toHaveBeenCalledWith(event);
  expect(query.mock.calls[1][0]).toContain('published_at = clock_timestamp()');
  expect(query.mock.calls[1][1]).toEqual([
    event.event_id,
    query.mock.calls[0][1][0],
  ]);
});

it('leaves a Redis failure recoverable without marking publication', async () => {
  const query = jest.fn().mockResolvedValueOnce([event]);
  const publish = jest.fn().mockRejectedValue(new Error('unavailable'));
  const dispatcher = new WalletOutboxDispatcher(
    { query } as unknown as DataSource,
    { publish } as never,
  );
  await expect(dispatcher.dispatch()).rejects.toThrow('unavailable');
  expect(query).toHaveBeenCalledTimes(1);
});
