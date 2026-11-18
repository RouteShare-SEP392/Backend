import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { ChatUpdatesService } from './chat-updates.service';

const port = Number(process.env.CHAT_LOCAL_REDIS_PORT);

(port ? describe : describe.skip)('booking chat updates over local Redis', () => {
  it('delivers a booking change across API instances without sending message content', async () => {
    const config = new ConfigService({ REDIS_HOST: '127.0.0.1', REDIS_PORT: port });
    const first = new ChatUpdatesService(config);
    const second = new ChatUpdatesService(config);
    const bookingId = randomUUID();
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 5000);
    first.onModuleInit();
    second.onModuleInit();
    const subscriber = second.listen(bookingId, abort.signal);
    // Redis connects asynchronously. Retry the same key to avoid a startup readiness race.
    const publish = setInterval(() => first.notify(bookingId), 100);
    try {
      await expect(subscriber.next()).resolves.toEqual({ value: [], done: false });
    } finally {
      clearInterval(publish);
      clearTimeout(timeout);
      await subscriber.return?.();
      first.onModuleDestroy();
      second.onModuleDestroy();
    }
  });
});
