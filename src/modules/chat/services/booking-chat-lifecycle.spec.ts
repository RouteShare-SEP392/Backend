import type { EntityManager } from 'typeorm';
import { closeBookingChat, openBookingChat } from './booking-chat-lifecycle';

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

it('snapshots the configured grace period using the persisted event time', async () => {
  const eventAt = new Date('2026-11-17T10:00:00Z');
  const query = jest.fn().mockResolvedValueOnce([
    { settingKey: 'chat.booking_send_grace_minutes', settingValue: '60' },
  ]);
  await closeBookingChat({ query } as unknown as EntityManager, 'booking-id', eventAt, 'GRACE');
  expect(query).toHaveBeenNthCalledWith(
    2,
    expect.stringContaining('send_cutoff_at IS NULL'),
    ['booking-id', new Date('2026-11-17T11:00:00Z')],
  );
});
