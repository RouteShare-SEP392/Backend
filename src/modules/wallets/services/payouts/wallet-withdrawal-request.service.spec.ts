import type { DataSource } from 'typeorm';
import type { SettingsService } from '../../../settings/services/settings.service';
import type { WalletLedgerService } from '../accounts/wallet-ledger.service';
import { WalletWithdrawalRequestService } from './wallet-withdrawal-request.service';

const withdrawal = {
  id: 'withdrawal',
  amount_vnd: '50000',
  bank_account_id: 'bank',
  status: 'QUEUED',
};

function fixture(...results: unknown[][]) {
  const query = jest.fn();
  for (const result of results) query.mockResolvedValueOnce(result);
  const manager = { query };
  const apply = jest.fn();
  const service = new WalletWithdrawalRequestService(
    {
      transaction: (fn: (m: typeof manager) => unknown) => fn(manager),
    } as unknown as DataSource,
    {
      getAppSettings: async () => ({ walletMinWithdrawalVnd: 50000 }),
    } as SettingsService,
    { apply } as unknown as WalletLedgerService,
  );
  return { service, query, manager, apply };
}

it('reserves the full withdrawal against an approved owner destination', async () => {
  const f = fixture([{ available_vnd: '100000' }], [], [withdrawal]);
  await expect(
    f.service.reserve('driver', 'request', 'bank', '50000'),
  ).resolves.toEqual({
    id: 'withdrawal',
    amountVnd: '50000',
    status: 'QUEUED',
  });
  expect(f.query.mock.calls[2][0]).toContain("status = 'APPROVED'");
  expect(f.query.mock.calls[2][1]).toEqual([
    'driver',
    'request',
    'bank',
    '50000',
  ]);
  expect(f.apply).toHaveBeenCalledWith(f.manager, 'driver', {
    operationId: 'withdrawal-hold:withdrawal',
    availableDeltaVnd: -50000n,
    heldDeltaVnd: 50000n,
  });
});

it('replays the existing request without holding funds again', async () => {
  const f = fixture([{}], [withdrawal]);
  await expect(
    f.service.reserve('driver', 'request', 'bank', '50000'),
  ).resolves.toMatchObject({ id: 'withdrawal' });
  expect(f.apply).not.toHaveBeenCalled();
});

it('rejects a conflicting replay and a new request below the threshold', async () => {
  const replay = fixture([{}], [withdrawal]);
  await expect(
    replay.service.reserve('driver', 'request', 'bank', '60000'),
  ).rejects.toThrow();
  const below = fixture([{ available_vnd: '50000' }], []);
  await expect(
    below.service.reserve('driver', 'request', 'bank', '49999'),
  ).rejects.toThrow();
  expect(replay.apply).not.toHaveBeenCalled();
  expect(below.apply).not.toHaveBeenCalled();
});

it('can withdraw the entire remainder below the minimum, but never more than is available', async () => {
  const f = fixture([{ available_vnd: '1500' }], [], [{ ...withdrawal, amount_vnd: '1500' }]);
  await expect(f.service.reserve('driver', 'request', 'bank', '1500')).resolves.toMatchObject({ amountVnd: '1500' });
  expect(f.apply).toHaveBeenCalledWith(f.manager, 'driver', expect.objectContaining({
    availableDeltaVnd: -1500n,
    heldDeltaVnd: 1500n,
  }));
  const insufficient = fixture([{ available_vnd: '1500' }], []);
  await expect(insufficient.service.reserve('driver', 'request', 'bank', '1501')).rejects.toThrow('Số dư khả dụng');
  expect(insufficient.apply).not.toHaveBeenCalled();
});

it('rejects a 70,000 VND request against a 40,000 VND available balance before inserting a withdrawal', async () => {
  const { service, query, apply } = fixture([{ available_vnd: '40000' }], []);

  await expect(service.reserve('driver', 'request', 'bank', '70000')).rejects.toThrow(
    'Số dư khả dụng không đủ.',
  );
  expect(query).toHaveBeenCalledTimes(2);
  expect(apply).not.toHaveBeenCalled();
});

it('rejects non-positive amount, closed withdrawal window, and unverified bank destination', async () => {
  const f = fixture([]);
  await expect(f.service.reserve('driver', 'request', 'bank', '0')).rejects.toThrow(
    'Số tiền rút phải là số nguyên dương.',
  );
  const closed = fixture([{ available_vnd: '100000' }], []);
  await expect(
    closed.service.reserve('driver', 'request', 'bank', '50000', false),
  ).rejects.toThrow('Tính năng rút tiền chưa mở.');
  const noBank = fixture([{ available_vnd: '100000' }], [], []);
  await expect(
    noBank.service.reserve('driver', 'request', 'bank', '50000'),
  ).rejects.toThrow('Không tìm thấy tài khoản nhận đã xác minh.');
});
