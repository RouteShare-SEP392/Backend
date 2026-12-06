import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import type { CollectionWebhook } from '../payos/payos-collection-client.service';
import { WalletLedgerService } from '../accounts/wallet-ledger.service';
import { WalletBalanceNotificationService } from '../accounts/wallet-balance-notification.service';

type TopupTransferResult =
  'CREDITED' | 'DUPLICATE' | 'RECONCILIATION' | 'IGNORED';

@Injectable()
export class WalletTopupReceiptService {
  constructor(
    private readonly db: DataSource,
    private readonly ledger: WalletLedgerService,
    private readonly config: ConfigService,
    private readonly walletNotices?: WalletBalanceNotificationService,
  ) {}

  async record(transfer: CollectionWebhook): Promise<TopupTransferResult> {
    return this.db.transaction((manager) => this.apply(manager, transfer));
  }

  async recordBatch(
    transfers: CollectionWebhook[],
    providerConfirmedPaid = false,
  ) {
    const settlementAccount = this.config
      .get<string>('PAYOS_COLLECTION_SETTLEMENT_ACCOUNT_NUMBER')
      ?.replace(/\s+/g, '');
    await this.db.transaction(async (manager) => {
      for (const transfer of transfers) {
        const matchesSettlementAccount = Boolean(
          providerConfirmedPaid &&
          transfers.length === 1 &&
          settlementAccount &&
          transfer.accountNumber === settlementAccount,
        );
        await this.apply(manager, transfer, matchesSettlementAccount);
      }
    });
  }

  private async apply(
    manager: EntityManager,
    transfer: CollectionWebhook,
    matchesSettlementAccount = false,
  ): Promise<TopupTransferResult> {
    if (transfer.code !== '00' || transfer.currency !== 'VND') return 'IGNORED';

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
      (topup.account_number === transfer.accountNumber ||
        topup.account_number === transfer.virtualAccountNumber ||
        matchesSettlementAccount) &&
      BigInt(topup.amount_vnd) === amount
        ? 'CREDITED'
        : 'RECONCILIATION';
    const inserted = await manager.query(
      `INSERT INTO driver_wallet_topup_transfers (provider_reference, topup_id, amount_vnd, status)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (provider_reference) DO UPDATE SET status = EXCLUDED.status
         WHERE driver_wallet_topup_transfers.status = 'RECONCILIATION'
           AND EXCLUDED.status = 'CREDITED'
           AND driver_wallet_topup_transfers.topup_id = EXCLUDED.topup_id
           AND driver_wallet_topup_transfers.amount_vnd = EXCLUDED.amount_vnd
         RETURNING provider_reference`,
      [transfer.reference, topup.id, amount.toString(), status],
    );
    if (!inserted.length) return 'DUPLICATE';
    if (status === 'RECONCILIATION') {
      await manager.query(
        "UPDATE driver_wallet_topups SET provider_status = 'RECONCILIATION' WHERE id = $1 AND credited_at IS NULL",
        [topup.id],
      );
      return status;
    }

    const driverId = topup.driver_id;
    const operationId = `topup:${topup.id}`;
    let balance = await this.ledger.apply(manager, driverId, {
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
    for (const debt of debts) {
      if (credited === 0n) break;
      const remaining = BigInt(debt.remaining_vnd);
      const applied = remaining < credited ? remaining : credited;
      balance = await this.ledger.apply(manager, driverId, {
        operationId: `topup-fee:${topup.id}:${debt.booking_id}`,
        bookingId: debt.booking_id,
        topupId: topup.id,
        availableDeltaVnd: -applied,
        heldDeltaVnd: 0n,
      });
      await manager.query(
        `UPDATE driver_wallet_fee_receivables SET collected_vnd = collected_vnd + $2
           WHERE booking_id = $1`,
        [debt.booking_id, applied.toString()],
      );
      credited -= applied;
    }
    await manager.query(
      'UPDATE driver_wallet_topups SET credited_at = clock_timestamp() WHERE id = $1',
      [topup.id],
    );
    if (this.walletNotices) {
      await this.walletNotices.persist(manager, driverId, topup.id, 'wallet.topup_credited', amount, balance.availableVnd);
    }
    return 'CREDITED';
  }
}
