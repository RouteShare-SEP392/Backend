import { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import type { WalletLedgerService } from '../services/accounts/wallet-ledger.service';
import type { PayosPayoutClient } from '../services/payos/payos-payout-client.service';
import { WalletPayoutWorker } from './wallet-payout.worker';

it('looks up an ambiguous payout with the same reference and settles it only once', async () => {
  const row = {
    id: 'withdrawal',
    driver_id: 'driver',
    amount_vnd: '10000',
    bank_bin: '970422',
    account_number: '0123456789',
    within_submission_window: true,
  };
  const payout = {
    id: 'provider-id',
    referenceId: row.id,
    approvalState: 'COMPLETED',
    transactions: [
      {
        amount: 10000,
        toBin: row.bank_bin,
        toAccountNumber: row.account_number,
        state: 'SUCCEEDED',
        reference: 'bank-reference',
      },
    ],
  };
  const submit = jest.fn().mockRejectedValueOnce(new Error('timeout'));
  const findByReference = jest
    .fn()
    .mockResolvedValueOnce([])
    .mockResolvedValue([payout]);
  const manager = {
    query: jest
      .fn()
      .mockResolvedValueOnce([{}])
      .mockResolvedValueOnce([{ status: 'PROCESSING' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{}])
      .mockResolvedValueOnce([{ status: 'SUCCEEDED' }]),
  };
  const apply = jest.fn();
  const worker = new WalletPayoutWorker(
    {
      query: jest.fn().mockResolvedValue([row]),
      transaction: (run: (m: typeof manager) => unknown) => run(manager),
    } as unknown as DataSource,
    new ConfigService({ WALLET_PAYOUT_ENABLED: 'true' }),
    { submit, findByReference } as unknown as PayosPayoutClient,
    { apply } as unknown as WalletLedgerService,
  );

  await worker.checkDue();
  expect(apply).not.toHaveBeenCalled();
  await worker.checkDue();
  await worker.checkDue();
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith(
    expect.objectContaining({ referenceId: row.id }),
    row.id,
  );
  expect(apply).toHaveBeenCalledTimes(1);
  expect(apply).toHaveBeenCalledWith(manager, 'driver', {
    operationId: 'withdrawal-settle:withdrawal',
    availableDeltaVnd: 0n,
    heldDeltaVnd: -10000n,
  });
});
