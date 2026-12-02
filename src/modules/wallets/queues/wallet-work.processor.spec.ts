import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import type { DataSource } from 'typeorm';
import { WalletWorkScheduler } from './wallet-work.processor';

jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => {},
  Processor: () => () => {},
  WorkerHost: class {},
}));

it('recovers both types of due work from PostgreSQL after queue failure', async () => {
  const add = jest
    .fn()
    .mockRejectedValueOnce(new Error('Redis unavailable'))
    .mockResolvedValue(undefined);
  const query = jest.fn().mockResolvedValue([{ topup: true, payout: true }]);
  const scheduler = new WalletWorkScheduler(
    { add } as unknown as Queue,
    { query } as unknown as DataSource,
    new ConfigService({
      PAYOS_COLLECTION_CLIENT_ID: 'collection',
      PAYOS_PAYOUT_CLIENT_ID: 'payout',
      PAYOS_PAYOUT_API_KEY: 'key',
      WALLET_PAYOUT_ENABLED: 'true',
    }),
  );
  await expect(scheduler.recover()).rejects.toThrow('Redis unavailable');
  await expect(scheduler.recover()).resolves.toBeUndefined();
  expect(query).toHaveBeenCalledTimes(2);
  expect(add).toHaveBeenCalledWith(
    'reconcile-topups',
    {},
    expect.objectContaining({ jobId: 'reconcile-topups' }),
  );
  expect(add).toHaveBeenCalledWith(
    'process-payouts',
    {},
    expect.objectContaining({ jobId: 'process-payouts' }),
  );
});
