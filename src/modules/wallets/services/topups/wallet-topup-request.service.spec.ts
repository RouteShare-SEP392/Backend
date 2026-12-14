import { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import type { PayosCollectionClient } from '../payos/payos-collection-client.service';
import { WalletTopupRequestService } from './wallet-topup-request.service';

const id = '11111111-1111-4111-8111-111111111111';
const pending = {
  id,
  order_code: '123',
  amount_vnd: '50000',
  qr_code: null,
  checkout_url: null,
};
const linked = {
  ...pending,
  qr_code: 'qr',
  checkout_url: 'https://pay.payos.vn/web/link',
};

it('distinguishes an unlinked checkout from a payment under reconciliation', async () => {
  const old = { ...pending, created_at: new Date(Date.now() - 31_000) };
  const f = fixture([old], [{ ...linked, provider_status: 'RECONCILIATION' }]);
  await expect(f.service.status('driver', id)).resolves.toMatchObject({
    state: 'CHECKOUT_UNAVAILABLE',
    checkoutUrl: null,
  });
  await expect(f.service.status('driver', id)).resolves.toMatchObject({
    state: 'RECONCILIATION',
  });
  expect(f.create).not.toHaveBeenCalled();
});

it('reads the persisted state only for the authenticated owner and requested id', async () => {
  const f = fixture([], [{ ...linked, credited_at: new Date() }]);
  await expect(f.service.status('other-driver', id)).rejects.toThrow(
    'Không tìm thấy',
  );
  expect(f.query).toHaveBeenCalledWith(
    expect.stringContaining('driver_id = $1 AND id = $2'),
    ['other-driver', id],
  );
  await expect(f.service.status('driver', id)).resolves.toMatchObject({
    state: 'CREDITED',
    qrCode: null,
  });
});

function fixture(...rows: unknown[]) {
  const query = jest.fn();
  rows.forEach((row) => query.mockResolvedValueOnce(row));
  const create = jest.fn().mockResolvedValue({
    paymentLinkId: 'link',
    accountNumber: '0123',
    qrCode: 'qr',
    checkoutUrl: linked.checkout_url,
  });
  return {
    query,
    create,
    service: new WalletTopupRequestService(
      { query } as unknown as DataSource,
      { create } as unknown as PayosCollectionClient,
      new ConfigService({ WALLET_TOPUP_ENABLED: 'true' }),
    ),
  };
}

it('creates a link for the request reserved by this caller', async () => {
  const f = fixture([], [pending], [linked]);
  await expect(f.service.request('driver', id, '50000')).resolves.toMatchObject(
    { qrCode: 'qr' },
  );
  expect(f.create).toHaveBeenCalledWith(123, 50000, 'NAPVI');
});

it('reuses a linked request and rejects amount changes', async () => {
  const f = fixture([linked], [linked]);
  await expect(f.service.request('driver', id, '50000')).resolves.toMatchObject(
    { qrCode: 'qr' },
  );
  await expect(f.service.request('driver', id, '60000')).rejects.toThrow();
  expect(f.create).not.toHaveBeenCalled();
});

it('does not submit another create request after an ambiguous response', async () => {
  const f = fixture([pending]);
  await expect(f.service.request('driver', id, '50000')).resolves.toMatchObject(
    { state: 'CREATING' },
  );
  expect(f.create).not.toHaveBeenCalled();
});

it('rejects non-positive amount, disabled topup flag, and missing wallet', async () => {
  const f = fixture([]);
  await expect(f.service.request('driver', id, '0')).rejects.toThrow(
    'Số tiền nạp phải là số nguyên dương.',
  );
  await expect(f.service.request('driver', id, '-10')).rejects.toThrow(
    'Số tiền nạp phải là số nguyên dương.',
  );
  const disabled = new WalletTopupRequestService(
    { query: jest.fn().mockResolvedValueOnce([]) } as unknown as DataSource,
    {} as PayosCollectionClient,
    new ConfigService({ WALLET_TOPUP_ENABLED: 'false' }),
  );
  await expect(disabled.request('driver', id, '50000')).rejects.toThrow(
    'Chưa mở nạp tiền vào ví.',
  );
  const noWallet = fixture([], [], []);
  await expect(noWallet.service.request('driver', id, '50000')).rejects.toThrow(
    'Không tìm thấy ví.',
  );
});
