import type { DataSource } from 'typeorm';
import { WalletTopupReceiptService } from './wallet-topup-receipt.service';
import { WalletLedgerService } from '../accounts/wallet-ledger.service';

const transfer = {
  orderCode: 501,
  amount: 50000,
  currency: 'VND',
  paymentLinkId: 'link',
  accountNumber: '0123456789',
  reference: 'bank-ref',
  code: '00',
};
const topup = {
  id: 'request',
  driver_id: 'driver',
  amount_vnd: '50000',
  payment_link_id: 'link',
  account_number: '0123456789',
  credited_at: null,
};

function setup(...results: unknown[]) {
  const query = jest.fn();
  results.forEach((result) => query.mockResolvedValueOnce(result));
  const manager = { query };
  const db = {
    transaction: (fn: (m: typeof manager) => unknown) => fn(manager),
  };
  const ledger = new WalletLedgerService();
  jest
    .spyOn(ledger, 'apply')
    .mockResolvedValue({ availableVnd: 42000n, heldVnd: 0n });
  return {
    service: new WalletTopupReceiptService(db as unknown as DataSource, ledger),
    query,
    ledger,
    manager,
  };
}

it('credits the transfer once after allocating outstanding fees', async () => {
  const f = setup(
    [topup],
    [{ provider_reference: 'bank-ref' }],
    [{ booking_id: 'booking', remaining_vnd: '8000' }],
    [],
    [],
    [],
  );
  await expect(f.service.record(transfer)).resolves.toBe('CREDITED');
  expect(f.ledger.apply).toHaveBeenCalledWith(f.manager, 'driver', {
    operationId: 'topup:request',
    availableDeltaVnd: 50000n,
    heldDeltaVnd: 0n,
  });
  expect(f.ledger.apply).toHaveBeenCalledWith(f.manager, 'driver', {
    operationId: 'topup-fee:request:booking',
    availableDeltaVnd: -8000n,
    heldDeltaVnd: 0n,
  });
});

it('never credits a replayed provider transfer', async () => {
  const f = setup([topup], []);
  await expect(f.service.record(transfer)).resolves.toBe('DUPLICATE');
  expect(f.ledger.apply).not.toHaveBeenCalled();
});

it.each([
  [{ ...topup, credited_at: new Date() }, transfer],
  [topup, { ...transfer, amount: 49999 }],
])(
  'records an additional or mismatched transfer for reconciliation',
  async (request, incoming) => {
    const f = setup([request], [{ provider_reference: 'bank-ref' }]);
    await expect(f.service.record(incoming)).resolves.toBe('RECONCILIATION');
    expect(f.query.mock.calls[1][1]).toContain('RECONCILIATION');
    expect(f.ledger.apply).not.toHaveBeenCalled();
  },
);
