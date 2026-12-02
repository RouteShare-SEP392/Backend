import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { PayosCollectionClient } from '../services/payos/payos-collection-client.service';
import { WalletTopupReceiptService } from '../services/topups/wallet-topup-receipt.service';

@Injectable()
export class WalletTopupReconciliationWorker
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(WalletTopupReconciliationWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;

  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
    private readonly payos: PayosCollectionClient,
    private readonly receipts: WalletTopupReceiptService,
  ) {}

  onModuleInit() {
    if (!this.config.get<string>('PAYOS_COLLECTION_CLIENT_ID')) return;
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = this.checkDue()
        .catch(() => this.logger.warn('Wallet top-up sweep failed.'))
        .finally(() => {
          this.running = undefined;
        });
    }, 15000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }

  async checkDue() {
    const rows = await this.db.query(`WITH due AS (
      SELECT id FROM driver_wallet_topups WHERE credited_at IS NULL
        AND payment_link_id IS NOT NULL AND next_check_at <= now()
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
          await this.receipts.recordBatch(evidence.transfers);
        } else if (
          evidence.amountPaid > 0 ||
          evidence.transfers.length ||
          evidence.status === 'PAID'
        ) {
          const mismatches = evidence.transfers.filter(
            (transfer) => transfer.amount !== amount,
          );
          if (mismatches.length) await this.receipts.recordBatch(mismatches);
          await this.db.query(
            `UPDATE driver_wallet_topups SET provider_status = 'RECONCILIATION'
            WHERE id = $1 AND credited_at IS NULL`,
            [row.id],
          );
        } else if (
          ['CANCELLED', 'EXPIRED', 'FAILED'].includes(evidence.status)
        ) {
          await this.db.query(
            `UPDATE driver_wallet_topups SET provider_status = 'CLOSED', next_check_at = NULL
            WHERE id = $1 AND credited_at IS NULL AND provider_status IS DISTINCT FROM 'RECONCILIATION'`,
            [row.id],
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
