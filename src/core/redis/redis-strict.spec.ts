import { ConfigService } from '@nestjs/config';
import { RedisService } from './redis.service';
const service = new RedisService(new ConfigService());
it('does not use memory fallback for authoritative draft storage', async () => {
  await service.setJson('test', { value: 1 }, 60);
  await expect(service.getJsonStrict('test')).rejects.toThrow();
  await expect(service.setJsonStrict('test', { value: 1 }, 60)).rejects.toThrow();
});
it('returns null only for missing keys; corrupt JSON/storage errors reject', async () => {
  const client = { get: jest.fn().mockResolvedValue(null), set: jest.fn().mockResolvedValue('OK') };
  (service as any).client = client;
  (service as any).isConnected = true;
  expect(await service.getJsonStrict('missing')).toBeNull();
  client.get.mockResolvedValue('{broken');
  await expect(service.getJsonStrict('bad')).rejects.toThrow();
  client.get.mockRejectedValue(new Error('redis'));
  await expect(service.getJsonStrict('bad')).rejects.toThrow();
});
