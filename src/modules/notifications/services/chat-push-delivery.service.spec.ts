import { ChatPushDeliveryService } from './chat-push-delivery.service';

it('sends only generic payload and stable identifiers after current-state authorization', async () => {
  const query = jest.fn()
    .mockResolvedValueOnce([[{ attempts: 0 }], 1])
    .mockResolvedValueOnce([{ token: 'token', message_id: 'message', recipient_id: 'recipient', booking_id: 'booking', enrollment_id: null }])
    .mockResolvedValueOnce([[], 1])
    .mockResolvedValueOnce([[], 1]);
  const push = { sendToTokens: jest.fn().mockResolvedValue([{ status: 'success' }]) };
  const service = new ChatPushDeliveryService({ query } as never, {} as never, push as never);
  await service.deliver('delivery');
  expect(push.sendToTokens).toHaveBeenCalledWith(['token'], {
    title: 'RouteShare', body: 'Bạn có tin nhắn mới',
    data: { notificationType: 'booking.chat.message', messageId: 'message', recipientId: 'recipient', bookingId: 'booking' },
  });
  expect(query.mock.calls[1][0]).toContain('msg.position>coalesce(rp.through_position,0)');
  expect(query.mock.calls[3][1][2]).toBe('ACCEPTED');
});

it('skips a stale token, read message or revoked subject without provider work', async () => {
  const query = jest.fn().mockResolvedValueOnce([[{ attempts: 0 }], 1]).mockResolvedValueOnce([]).mockResolvedValueOnce([[], 1]);
  const push = { sendToTokens: jest.fn() };
  const service = new ChatPushDeliveryService({ query } as never, {} as never, push as never);
  await service.deliver('delivery');
  expect(push.sendToTokens).not.toHaveBeenCalled();
  expect(query.mock.calls[2][1][2]).toBe('SKIPPED');
});

it('schedules durable retry after a transient provider failure', async () => {
  const query = jest.fn().mockResolvedValueOnce([[{ attempts: 0 }], 1])
    .mockResolvedValueOnce([{ token: 'token', message_id: 'message', recipient_id: 'recipient', enrollment_id: 'enrollment' }])
    .mockResolvedValue([[], 1]);
  const push = { sendToTokens: jest.fn().mockResolvedValue([{ status: 'transient', retryAfterMs: 60000 }]) };
  const service = new ChatPushDeliveryService({ query } as never, {} as never, push as never);
  await service.deliver('delivery');
  expect(push.sendToTokens.mock.calls[0][1].data).toMatchObject({ recurringEnrollmentId: 'enrollment', notificationType: 'enrollment.chat.message' });
  expect(query.mock.calls[3][0]).toContain("state='PENDING'");
  expect(query.mock.calls[3][1][2]).toBeGreaterThanOrEqual(60000);
});
