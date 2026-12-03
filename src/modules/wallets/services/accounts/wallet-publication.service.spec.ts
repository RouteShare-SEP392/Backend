import type { EntityManager } from 'typeorm';
import { checkWalletPublication } from './wallet-publication.service';

function managerFor(balance: string, hasDebt: boolean) {
  const query = jest
    .fn()
    .mockResolvedValueOnce([{ available_vnd: balance }])
    .mockResolvedValueOnce([{ has_debt: hasDebt }]);
  return { query } as unknown as EntityManager;
}

it('accepts the exact threshold and locks the available wallet balance', async () => {
  const manager = managerFor('50000', false);
  await expect(
    checkWalletPublication(manager, 'driver', 50000),
  ).resolves.toBeUndefined();
  expect(manager.query).toHaveBeenCalledWith(
    expect.stringContaining('FOR UPDATE'),
    ['driver'],
  );
});

it.each([
  ['49999', false],
  ['50000', true],
])('blocks publication at balance %s and debt %s', async (balance, hasDebt) => {
  await expect(
    checkWalletPublication(managerFor(balance, hasDebt), 'driver', 50000),
  ).rejects.toMatchObject({ code: 'DRIVER_FEE_BALANCE_EXHAUSTED' });
});

it('blocks publication when the driver has not opened a wallet', async () => {
  const manager = {
    query: jest.fn().mockResolvedValue([]),
  } as unknown as EntityManager;
  await expect(
    checkWalletPublication(manager, 'driver', 0),
  ).rejects.toMatchObject({ code: 'DRIVER_FEE_BALANCE_EXHAUSTED' });
});

it('requires the estimated fee if higher than the configured minimum', async () => {
  await expect(checkWalletPublication(managerFor('10000', false), 'driver', 10000, 12000n))
    .rejects.toMatchObject({ code: 'DRIVER_FEE_BALANCE_EXHAUSTED', message: expect.stringContaining('nạp thêm 2.000 đ') });
  await expect(checkWalletPublication(managerFor('12000', false), 'driver', 10000, 12000n))
    .resolves.toBeUndefined();
});
