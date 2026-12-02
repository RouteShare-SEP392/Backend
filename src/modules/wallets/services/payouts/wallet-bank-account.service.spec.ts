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

it('validates account input and scopes submission to the driver wallet', async () => {
  const query = jest
    .fn()
    .mockResolvedValueOnce([{ driver_id: 'driver' }])
    .mockResolvedValueOnce([row]);
  const lookup = { name: jest.fn().mockResolvedValue(row.accountHolder) };
  const service = new WalletBankAccountService(
    {
      query,
    } as unknown as DataSource,
    lookup as never,
  );
  await expect(
    service.submit('driver', '970422', '0123456789', 'NGUYEN VAN A'),
  ).resolves.toMatchObject({
    lastFour: '6789',
    status: 'APPROVED',
  });
  expect(query.mock.calls[1][1]).toEqual([
    'driver',
    '970422',
    '0123456789',
    'NGUYEN VAN A',
  ]);
  await expect(
    service.submit('driver', '970422', 'invalid', 'A'),
  ).rejects.toThrow();
  expect(query).toHaveBeenCalledTimes(2);
});

it('rejects a beneficiary name that differs from the verified provider response', async () => {
  const query = jest.fn().mockResolvedValueOnce([{ driver_id: 'driver' }]);
  const lookup = { name: jest.fn().mockResolvedValue(row.accountHolder) };
  const service = new WalletBankAccountService(
    { query } as unknown as DataSource,
    lookup as never,
  );

  await expect(
    service.submit('driver', '970422', '0123456789', 'OTHER NAME'),
  ).rejects.toThrow('Tên người thụ hưởng đã thay đổi');
  expect(query).toHaveBeenCalledTimes(1);
});
