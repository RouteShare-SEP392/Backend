import { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import type { PayosCollectionClient } from '../services/payos/payos-collection-client.service';
import type { WalletTopupReceiptService } from '../services/topups/wallet-topup-receipt.service';
import { WalletTopupReconciliationWorker } from './wallet-topup-reconciliation.worker';

it.each([
  ['PAID', 100, true],
  ['PAID', 150, false],
  ['UNDERPAID', 50, false],
])(
  'checks %s and a provider total of %i before settling',
  async (status, amountPaid, canCredit) => {
    const transfer = { amount: 100, reference: 'transfer' };
    const query = jest
      .fn()
      .mockResolvedValueOnce([
        {
          id: 'id',
          order_code: '12',
          payment_link_id: 'link',
          amount_vnd: '100',
        },
      ]);
    const lookup = jest
      .fn()
      .mockResolvedValue({ status, amountPaid, transfers: [transfer] });
    const recordBatch = jest.fn();
    const worker = new WalletTopupReconciliationWorker(
      { query } as unknown as DataSource,
      new ConfigService(),
      { lookup } as unknown as PayosCollectionClient,
      { recordBatch } as unknown as WalletTopupReceiptService,
    );
    await worker.checkDue();
    expect(lookup).toHaveBeenCalledWith(12, 'link', 100);
    if (canCredit) expect(recordBatch).toHaveBeenCalledWith([transfer]);
    else {
      expect(recordBatch).not.toHaveBeenCalled();
      expect(query).toHaveBeenLastCalledWith(
        expect.stringContaining('RECONCILIATION'),
        ['id'],
      );
    }
  },
);
