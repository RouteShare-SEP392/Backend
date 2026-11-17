import type { EntityManager } from 'typeorm';
import { openBookingChat } from './booking-chat-lifecycle';

it('uses the caller transaction to create the conversation and its confirmation milestone', async () => {
  const query = jest.fn().mockResolvedValue([]);
  const manager = { query } as unknown as EntityManager;
  const confirmedAt = new Date('2026-11-17T10:00:00Z');

  await openBookingChat(manager, 'booking-id', confirmedAt, 30);

  expect(query).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining('ON CONFLICT (booking_id) DO NOTHING'),
    ['booking-id', confirmedAt, 30],
  );
  expect(query.mock.calls[0][0]).toContain('ON CONFLICT (conversation_id, milestone) DO NOTHING');
});
