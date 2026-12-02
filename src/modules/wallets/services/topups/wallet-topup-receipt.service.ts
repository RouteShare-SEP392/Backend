import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { CollectionWebhook } from '../payos/payos-collection-client.service';
import { WalletLedgerService } from '../accounts/wallet-ledger.service';

type TopupTransferResult =
  'CREDITED' | 'DUPLICATE' | 'RECONCILIATION' | 'IGNORED';

@Injectable()
export class WalletTopupReceiptService {
  constructor(
    private readonly db: DataSource,
    private readonly ledger: WalletLedgerService,
  ) {}

  async record(transfer: CollectionWebhook): Promise<TopupTransferResult> {
    if (transfer.code !== '00' || transfer.currency !== 'VND') return 'IGNORED';

    return this.db.transaction(async (manager) => {
      const [topup] = await manager.query(
        `SELECT id, driver_id, amount_vnd, payment_link_id, account_number, credited_at
         FROM driver_wallet_topups WHERE order_code = $1 FOR UPDATE`,
        [transfer.orderCode],
      );
      if (!topup) return 'IGNORED';
      if (!topup.payment_link_id) {
        throw new ServiceUnavailableException(
          'Yêu cầu nạp tiền đang được đối soát.',
        );
      }

      const amount = BigInt(transfer.amount);
      const status =
        !topup.credited_at &&
        topup.payment_link_id === transfer.paymentLinkId &&
        topup.account_number === transfer.accountNumber &&
        BigInt(topup.amount_vnd) === amount
          ? 'CREDITED'
          : 'RECONCILIATION';
      const inserted = await manager.query(
        `INSERT INTO driver_wallet_topup_transfers (provider_reference, topup_id, amount_vnd, status)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (provider_reference) DO NOTHING RETURNING provider_reference`,
        [transfer.reference, topup.id, amount.toString(), status],
      );
      if (!inserted.length) return 'DUPLICATE';
      if (status === 'RECONCILIATION') return status;

      const driverId = topup.driver_id;
      const operationId = `topup:${topup.id}`;
      await this.ledger.apply(manager, driverId, {
        operationId,
        availableDeltaVnd: amount,
        heldDeltaVnd: 0n,
      });
      const debts = await manager.query(
        `SELECT booking_id, due_vnd - collected_vnd AS remaining_vnd
         FROM driver_wallet_fee_receivables
         WHERE driver_id = $1 AND collected_vnd < due_vnd
         ORDER BY created_at, booking_id FOR UPDATE`,
        [driverId],
      );
      let credited = amount;
      const collections: { bookingId: string; amountVnd: string }[] = [];
      for (const debt of debts) {
        if (credited === 0n) break;
        const remaining = BigInt(debt.remaining_vnd);
        const applied = remaining < credited ? remaining : credited;
        await this.ledger.apply(manager, driverId, {
          operationId: `topup-fee:${topup.id}:${debt.booking_id}`,
          availableDeltaVnd: -applied,
          heldDeltaVnd: 0n,
        });
        await manager.query(
          `UPDATE driver_wallet_fee_receivables SET collected_vnd = collected_vnd + $2
           WHERE booking_id = $1`,
          [debt.booking_id, applied.toString()],
        );
        credited -= applied;
        collections.push({
          bookingId: debt.booking_id,
          amountVnd: applied.toString(),
        });
      }
      await manager.query(
        'UPDATE driver_wallet_topups SET credited_at = clock_timestamp() WHERE id = $1',
        [topup.id],
      );
      await manager.query(
        `INSERT INTO driver_wallet_outbox (event_id, event_type, payload)
         VALUES ($1, 'WALLET_TOPUP_CREDITED', $2::jsonb)`,
        [
          operationId,
          JSON.stringify({
            driverId,
            amountVnd: amount.toString(),
            availableCreditVnd: credited.toString(),
            collections,
          }),
        ],
      );
      return 'CREDITED';
    });
  }
}
