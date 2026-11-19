import { ChatSubscriptionResolver } from './chat-subscription.resolver';

const actor = 'aefdef34-1134-4378-8de7-b358de0393dc';
const booking = 'b0c5e834-af04-483e-8735-44cd140704ed';

it('rejects missing credentials before checking the conversation', async () => {
  const history = { list: jest.fn() };
  const resolver = new ChatSubscriptionResolver({} as never, history as never, {} as never);
  await expect(resolver.bookingChatChanged(booking)).rejects.toThrow('Phiên đăng nhập không hợp lệ.');
  expect(history.list).not.toHaveBeenCalled();
});

it('rechecks access before each realtime signal and terminates on revocation', async () => {
  const jwt = { verifyAsync: jest.fn(async () => ({ sub: actor, exp: Math.floor(Date.now() / 1000) + 60 })) };
  const history = { list: jest.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('revoked')) };
  const updates = { async *listen() { yield []; } };
  const resolver = new ChatSubscriptionResolver(jwt as never, history as never, updates as never);
  const stream = await resolver.bookingChatChanged(booking, 'token');

  await expect(stream.next()).resolves.toEqual({ value: true, done: false });
  await expect(stream.next()).rejects.toThrow('revoked');
  expect(history.list).toHaveBeenNthCalledWith(2, actor, booking, 1);
});
