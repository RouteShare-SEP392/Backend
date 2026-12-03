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

it('returns the full small withdrawal to available balance after a confirmed payout failure', async () => {
  const row = {
    id: 'withdrawal',
    driver_id: 'driver',
    amount_vnd: '1500',
    provider_payout_id: 'payout',
  };
  const manager = {
    query: jest
      .fn()
      .mockResolvedValueOnce([{}])
      .mockResolvedValueOnce([
        { status: 'PROCESSING', provider_payout_id: 'payout', submission_started: true },
      ]),
  };
  const apply = jest.fn();
  const worker = new WalletPayoutWorker(
    {
      query: jest.fn().mockResolvedValue([row]),
      transaction: (run: (m: typeof manager) => unknown) => run(manager),
    } as unknown as DataSource,
    new ConfigService(),
    {
      getById: jest.fn().mockResolvedValue({
        id: 'payout',
        referenceId: row.id,
        approvalState: 'FAILED',
        transactions: [{ state: 'FAILED' }],
      }),
    } as unknown as PayosPayoutClient,
    { apply } as unknown as WalletLedgerService,
  );

  await worker.checkDue();

  expect(apply).toHaveBeenCalledWith(manager, 'driver', {
    operationId: 'withdrawal-settle:withdrawal',
    availableDeltaVnd: 1500n,
    heldDeltaVnd: -1500n,
  });
  expect(manager.query).toHaveBeenLastCalledWith(expect.any(String), [
    row.id,
    'payout',
    'FAILED',
    null,
  ]);
});

it.each([
  { claimedSubmission: false, lockedSubmission: false, refunded: true },
  { claimedSubmission: true, lockedSubmission: true, refunded: false },
  { claimedSubmission: false, lockedSubmission: true, refunded: false },
])(
  'only releases an expired hold when submission never started ($claimedSubmission, $lockedSubmission)',
  async ({ claimedSubmission, lockedSubmission, refunded }) => {
    const row = {
      id: 'withdrawal',
      driver_id: 'driver',
      amount_vnd: '10000',
      within_submission_window: false,
      submission_started: claimedSubmission,
    };
    const manager = {
      query: jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { status: 'PROCESSING', submission_started: lockedSubmission },
        ])
        .mockResolvedValueOnce([]),
    };
    const apply = jest.fn();
    const submit = jest.fn();
    const worker = new WalletPayoutWorker(
      {
        query: jest.fn().mockResolvedValue([row]),
        transaction: (run: (m: typeof manager) => unknown) => run(manager),
      } as unknown as DataSource,
      new ConfigService({ WALLET_PAYOUT_ENABLED: 'true' }),
      {
        submit,
        findByReference: jest.fn().mockResolvedValue([]),
      } as unknown as PayosPayoutClient,
      { apply } as unknown as WalletLedgerService,
    );

    await worker.checkDue();
    expect(submit).not.toHaveBeenCalled();
    if (refunded) {
      expect(apply).toHaveBeenCalledWith(manager, 'driver', {
        operationId: 'withdrawal-settle:withdrawal',
        availableDeltaVnd: 10000n,
        heldDeltaVnd: -10000n,
      });
      expect(manager.query).toHaveBeenLastCalledWith(expect.any(String), [
        row.id,
        null,
        'FAILED',
        null,
      ]);
    } else {
      expect(apply).not.toHaveBeenCalled();
    }
  },
);
