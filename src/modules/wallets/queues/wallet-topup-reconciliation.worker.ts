import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PayosCollectionClient } from '../services/payos/payos-collection-client.service';
import { WalletTopupReceiptService } from '../services/topups/wallet-topup-receipt.service';

@Injectable()
export class WalletTopupReconciliationWorker {
  private readonly logger = new Logger(WalletTopupReconciliationWorker.name);

  constructor(
    private readonly db: DataSource,
    private readonly payos: PayosCollectionClient,
    private readonly receipts: WalletTopupReceiptService,
  ) {}

  async checkDue() {
    const rows = await this.db.query(`WITH due AS (
      SELECT id FROM driver_wallet_topups WHERE credited_at IS NULL
        AND next_check_at <= now()
      ORDER BY next_check_at, id LIMIT 4 FOR UPDATE SKIP LOCKED
    ), claimed AS (
      UPDATE driver_wallet_topups t SET check_attempts = check_attempts + 1,
        next_check_at = now() + interval '2 minutes' * power(2, least(check_attempts, 9))
      FROM due WHERE t.id = due.id RETURNING t.id, order_code, payment_link_id, amount_vnd
    ) SELECT * FROM claimed`);
    for (const row of rows) {
      try {
        const amount = Number(row.amount_vnd);
        const evidence = await this.payos.lookup(
          Number(row.order_code),
          row.payment_link_id,
          amount,
        );
        if (
          evidence.status === 'PAID' &&
          evidence.amountPaid >= amount &&
          evidence.transfers.length &&
          evidence.transfers.reduce(
            (sum, item) => sum + BigInt(item.amount),
            0n,
          ) === BigInt(evidence.amountPaid)
        ) {
          if (row.payment_link_id) {
            await this.receipts.recordBatch(evidence.transfers, true);
          } else {
            await this.db.query(
              "UPDATE driver_wallet_topups SET provider_status = 'RECONCILIATION' WHERE id = $1 AND credited_at IS NULL",
              [row.id],
            );
          }
        } else if (
          evidence.amountPaid > 0 ||
          evidence.transfers.length ||
          evidence.status === 'PAID'
        ) {
          const mismatches = evidence.transfers.filter(
            (transfer) => transfer.amount !== amount,
          );
          if (row.payment_link_id && mismatches.length)
            await this.receipts.recordBatch(mismatches);
          await this.db.query(
            `UPDATE driver_wallet_topups SET provider_status = 'RECONCILIATION'
            WHERE id = $1 AND credited_at IS NULL`,
            [row.id],
          );
        } else if (
          ['CANCELLED', 'EXPIRED', 'FAILED'].includes(evidence.status)
        ) {
          await this.db.query(
            `UPDATE driver_wallet_topups SET provider_status = $2, next_check_at = NULL
            WHERE id = $1 AND credited_at IS NULL AND provider_status IS DISTINCT FROM 'RECONCILIATION'`,
            [row.id, evidence.status],
          );
        }
      } catch {
        this.logger.warn(
          `Wallet top-up check failed for ${row.id}. Scheduled retry retained.`,
        );
      }
    }
  }
}
