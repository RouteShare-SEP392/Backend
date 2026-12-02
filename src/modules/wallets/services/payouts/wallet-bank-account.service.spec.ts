import type { DataSource } from 'typeorm';
import { WalletBankAccountService } from './wallet-bank-account.service';

const row = {
  id: 'account',
  driverId: 'driver',
  bankBin: '970422',
  accountHolder: 'NGUYEN VAN A',
  lastFour: '6789',
  status: 'APPROVED',
};

it('only approves a pending account and records the reviewer', async () => {
  const query = jest.fn().mockResolvedValue([row]);
  const service = new WalletBankAccountService({
    query,
  } as unknown as DataSource);
  await expect(service.review('admin', 'account', true)).resolves.toEqual(row);
  expect(query.mock.calls[0][0]).toContain("status = 'PENDING'");
  expect(query.mock.calls[0][1]).toEqual(['account', 'admin', 'APPROVED']);
});

it('rejects a stale or repeated review', async () => {
  const query = jest.fn().mockResolvedValue([]);
  const service = new WalletBankAccountService({
    query,
  } as unknown as DataSource);
  await expect(service.review('admin', 'account', false)).rejects.toThrow();
});

it('validates account input and scopes submission to the driver wallet', async () => {
  const query = jest.fn().mockResolvedValue([{ ...row, status: 'PENDING' }]);
  const service = new WalletBankAccountService({
    query,
  } as unknown as DataSource);
  await expect(
    service.submit('driver', '970422', '0123456789', ' NGUYEN VAN A '),
  ).resolves.toMatchObject({
    lastFour: '6789',
    status: 'PENDING',
  });
  expect(query.mock.calls[0][1]).toEqual([
    'driver',
    '970422',
    '0123456789',
    'NGUYEN VAN A',
  ]);
  await expect(
    service.submit('driver', '970422', 'invalid', 'A'),
  ).rejects.toThrow();
  expect(query).toHaveBeenCalledTimes(1);
});
