import { ChatMessageService } from './chat-message.service';

const conversationId = 'aefdef34-1134-4378-8de7-b358de0393dc';
const requestId = 'b0c5e834-af04-483e-8735-44cd140704ed';
const now = new Date('2026-11-17T10:00:00Z');

function setup(cutoff: Date | null = null, existing?: object, sent = 0) {
  const hidden = new Set<unknown>();
  const query = jest.fn(async (sql: string, _params: unknown[]) => {
    if (sql.includes('FOR UPDATE')) return [{ bookingId: 'booking', driverId: 'driver', passengerId: 'passenger', cutoff }];
    if (sql.includes('clock_timestamp')) return [{ now }];
    if (sql.includes('INSERT INTO booking_chat_hidden_participants')) hidden.add(_params[1]);
    if (sql.includes('SELECT 1 FROM booking_chat_hidden_participants')) {
      return hidden.has(_params[1]) ? [1] : [];
    }
    if (sql.includes('client_request_id =')) return existing ? [existing] : [];
    if (sql.includes('count(*)')) return [{ sent }];
    if (sql.includes('INSERT INTO booking_chat_read_positions')) return [{ changed: true, valid: true }];
    if (sql.includes('INSERT INTO booking_chat_messages')) return [{ id: 'saved', body: 'hello' }];
    return [];
  });
  const manager = { query };
  const settings = { getAppSettings: jest.fn(async () => ({ chatMessageRetentionDays: 7 })) };
  const db = { transaction: (fn: (m: typeof manager) => unknown) => fn(manager) };
  const delivery = { persist: jest.fn(async () => []), enqueueCreated: jest.fn(async () => {}) };
  return { query, settings, delivery, service: new ChatMessageService(db as never, settings as never, delivery as never, { notify: jest.fn() } as never) };
}

it('hides chat for one participant without blocking the other participant from sending', async () => {
  const { service } = setup();
  await expect(service.hideForMe('passenger', conversationId)).resolves.toBe(true);
  await expect(service.hideForMe('passenger', conversationId)).resolves.toBe(true);
  await expect(service.send('passenger', conversationId, requestId, 'hello')).rejects.toThrow(
    'Không tìm thấy cuộc trò chuyện.',
  );
  await expect(service.send('driver', conversationId, requestId, 'hello')).resolves.toMatchObject({
    body: 'hello',
  });
});

it('persists a participant message with the accepted expiry setting', async () => {
  const { service, query, delivery } = setup();
  await expect(service.send('driver', conversationId, requestId, ' hello ')).resolves.toMatchObject({ id: 'saved' });
  expect(delivery.persist).toHaveBeenCalledWith(expect.anything(), 'saved', 'passenger');
  expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO notifications'))).toBe(false);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("interval '24 hours'"), [
    conversationId, 'driver', requestId, 'hello', now, 7,
  ]);
});

it('returns an accepted retry during read-only without consuming new-send quota', async () => {
  const existing = { id: 'saved', body: 'hello', expiresAt: new Date(now.getTime() + 1000) };
  const { service, query, settings } = setup(now, existing, 10);
  await expect(service.send('driver', conversationId, requestId, 'hello')).resolves.toEqual(existing);
  expect(settings.getAppSettings).not.toHaveBeenCalled();
  expect(query.mock.calls.some(([sql]) => sql.includes('count(*)'))).toBe(false);
});

it('rejects new writes at the cutoff and when the account reaches the rate limit', async () => {
  await expect(setup(now).service.send('driver', conversationId, requestId, 'hello')).rejects.toThrow('Cuộc trò chuyện đã đóng.');
  await expect(setup(null, undefined, 10).service.send('driver', conversationId, requestId, 'hello')).rejects.toThrow('Bạn gửi quá nhanh');
});

it('advances the read marker monotonically during the read-only window', async () => {
  const { service, query } = setup(now);
  await expect(service.markRead('passenger', conversationId, requestId)).resolves.toBe(true);
  expect(query).toHaveBeenCalledWith(expect.stringContaining('through_position < excluded.through_position'), [
    conversationId, 'passenger', requestId, now,
  ]);
});

it('never mutates the read marker after participant access expires', async () => {
  const { service, query } = setup(new Date(now.getTime() - 86400000));
  await expect(service.markRead('passenger', conversationId, requestId)).rejects.toThrow('Không tìm thấy cuộc trò chuyện.');
  expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO booking_chat_read_positions'))).toBe(false);
});

it('enforces 2000-char message boundary, rejects blank text, and blocks conflicting requestId reuse', async () => {
  await expect(setup().service.send('driver', conversationId, requestId, ' '.repeat(2) + 'a'.repeat(2000))).resolves.toMatchObject({ id: 'saved' });
  await expect(setup().service.send('driver', conversationId, requestId, 'a'.repeat(2001))).rejects.toThrow('Tin nhắn không hợp lệ.');
  await expect(setup().service.send('driver', conversationId, requestId, '   ')).rejects.toThrow('Tin nhắn không hợp lệ.');
  const conflict = setup(null, { id: 'saved', body: 'different', expiresAt: new Date(now.getTime() + 1000) });
  await expect(conflict.service.send('driver', conversationId, requestId, 'hello')).rejects.toThrow('Mã gửi đã được sử dụng.');
});
