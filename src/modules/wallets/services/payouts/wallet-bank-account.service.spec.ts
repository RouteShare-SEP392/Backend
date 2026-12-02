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
