import { ForbiddenException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { WalletAccountService } from './wallet-account.service';

function fixture(...rows: unknown[]) {
  const query = jest.fn();
  for (const result of rows) query.mockResolvedValueOnce(result);
  const db = {
    transaction: (fn: (manager: { query: typeof query }) => unknown) =>
      fn({ query }),
  };
  return {
    service: new WalletAccountService(db as unknown as DataSource),
    query,
  };
}

it('returns the existing wallet after an idempotent open', async () => {
  const { service, query } = fixture(
    [{ id: 'profile' }],
    [],
    [{ availableVnd: '50000', heldVnd: '0' }],
  );
  await expect(service.open('driver')).resolves.toEqual({
    availableVnd: '50000',
    heldVnd: '0',
  });
  expect(query.mock.calls[0][0]).toContain('FOR SHARE');
  expect(query).toHaveBeenNthCalledWith(
    1,
    expect.stringContaining('verification.type = $3 AND verification.status = $4'),
    ['driver', 'APPROVED', 'IDENTITY_CARD', 'APPROVED'],
  );
  expect(query.mock.calls[1][0]).toContain(
    'ON CONFLICT (driver_id) DO NOTHING',
  );
});

it('rejects opening without approved identity and profile', async () => {
  const { service, query } = fixture([]);
  await expect(service.open('driver')).rejects.toBeInstanceOf(
    ForbiddenException,
  );
  expect(query).toHaveBeenCalledTimes(1);
});
