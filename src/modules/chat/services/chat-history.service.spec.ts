import { ChatHistoryService } from './chat-history.service';

const bookingId = 'aefdef34-1134-4378-8de7-b358de0393dc';

it('does not disclose a missing or expired conversation', async () => {
  const query = jest.fn().mockResolvedValue([]);
  const service = new ChatHistoryService({ query } as never, {} as never);
  await expect(service.list('actor', bookingId, 20)).rejects.toThrow('Không tìm thấy cuộc trò chuyện.');
  expect(query).toHaveBeenCalledWith(expect.stringContaining('c.send_cutoff_at'), [
    bookingId, 'actor', null, 21, null,
  ]);
});

it('returns a bounded page with the next history cursor', async () => {
  const query = jest.fn().mockResolvedValue([
    { conversationId: 'chat', canSend: false, position: '20', id: 'm20' },
    { conversationId: 'chat', canSend: false, position: '19', id: 'm19' },
  ]);
  const service = new ChatHistoryService({ query } as never, {} as never);
  await expect(service.list('actor', bookingId, 1)).resolves.toMatchObject({
    conversationId: 'chat', canSend: false, nextCursor: '20', messages: [{ id: 'm20' }],
  });
});
