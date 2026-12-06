import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { WalletLedgerService } from '../services/accounts/wallet-ledger.service';
import { PayosPayoutClient } from '../services/payos/payos-payout-client.service';
import { confirmedPayoutTransfer } from '../services/payouts/payout-evidence.service';
import { WalletBalanceNotificationService } from '../services/accounts/wallet-balance-notification.service';

interface Withdrawal {
  id: string;
  driver_id: string;
  amount_vnd: string;
  bank_bin: string;
  account_number: string;
  provider_payout_id: string | null;
  submission_started: boolean;
  within_submission_window: boolean;
}

@Injectable()
export class WalletPayoutWorker {
  private readonly logger = new Logger(WalletPayoutWorker.name);

  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
    private readonly payos: PayosPayoutClient,
    private readonly ledger: WalletLedgerService,
    private readonly walletNotices?: WalletBalanceNotificationService,
  ) {}

  async checkDue() {
    const rows: Withdrawal[] = await this.db.query(
      `WITH due AS (
      SELECT id FROM driver_wallet_withdrawals
      WHERE status IN ('QUEUED', 'PROCESSING') AND next_check_at <= now()
        AND (status = 'PROCESSING' OR $1)
      ORDER BY next_check_at, id LIMIT 4 FOR UPDATE SKIP LOCKED
    ), claimed AS (
      UPDATE driver_wallet_withdrawals w SET status = 'PROCESSING',
        first_submission_at = COALESCE(first_submission_at, now()),
        next_check_at = now() + interval '2 minutes'
      FROM due WHERE w.id = due.id
      RETURNING w.*, first_submission_at > now() - interval '15 minutes' AS within_submission_window
    ) SELECT * FROM claimed`,
      [this.config.get<string>('WALLET_PAYOUT_ENABLED') === 'true'],
    );
    for (const row of rows) {
      try {
        await this.process(row);
      } catch {
        this.logger.warn(`Payout ${row.id} pending reconciliation.`);
      }
    }
  }

  private async process(row: Withdrawal) {
    const amount = BigInt(row.amount_vnd);
    const referenceId = row.id;
    const results = row.provider_payout_id
      ? [await this.payos.getById(row.provider_payout_id)]
      : await this.payos.findByReference(referenceId);
    if (results.length > 1)
      throw new Error('Multiple payouts matched the same reference');
    let payout = results[0];
    if (!payout && !row.within_submission_window && !row.submission_started) {
      await this.settle(row, null, null, true);
      return;
    }
    if (
      !payout &&
      row.within_submission_window &&
      this.config.get<string>('WALLET_PAYOUT_ENABLED') === 'true'
    ) {
      const claimed = await this.db.query(
        `WITH marked AS (
           UPDATE driver_wallet_withdrawals SET submission_started = true
             WHERE id = $1 AND status = 'PROCESSING' AND provider_payout_id IS NULL
               AND first_submission_at > clock_timestamp() - interval '15 minutes'
           RETURNING id
         ) SELECT id FROM marked`,
        [row.id],
      );
      if (!claimed.length) return;
      payout = await this.payos.submit(
        {
          referenceId,
          amount: Number(amount),
          description: 'RUTVI',
          toBin: row.bank_bin,
          toAccountNumber: row.account_number,
        },
        row.id,
      );
    }
    if (!payout || payout.referenceId !== referenceId) return;
    const transfer = confirmedPayoutTransfer(
      {
        referenceId,
        amountVnd: amount,
        bankBin: row.bank_bin,
        accountNumber: row.account_number,
      },
      payout,
    );
    const failed =
      ['REJECTED', 'CANCELLED', 'FAILED'].includes(payout.approvalState) &&
      payout.transactions.every((tx) =>
        ['FAILED', 'CANCELLED'].includes(
          (tx as { state?: string } | null)?.state,
        ),
      );

    await this.settle(row, payout.id, transfer?.bankReference ?? null, failed);
  }

  private async settle(
    row: Withdrawal,
    payoutId: string | null,
    bankReference: string | null,
    failed: boolean,
  ) {
    const amount = BigInt(row.amount_vnd);
    const notices = await this.db.transaction(async (manager) => {
      await manager.query(
        'SELECT driver_id FROM driver_wallets WHERE driver_id = $1 FOR UPDATE',
        [row.driver_id],
      );
      const [current] = await manager.query(
        'SELECT status, provider_payout_id, submission_started FROM driver_wallet_withdrawals WHERE id = $1 FOR UPDATE',
        [row.id],
      );
      if (
        current?.status !== 'PROCESSING' ||
        (current.provider_payout_id &&
          current.provider_payout_id !== payoutId) ||
        (!payoutId && current.submission_started)
      )
        return;
      const balance = bankReference || failed
        ? await this.ledger.apply(manager, row.driver_id, {
          operationId: `withdrawal-settle:${row.id}`,
          availableDeltaVnd: bankReference ? 0n : amount,
          heldDeltaVnd: -amount,
        })
        : null;
      await manager.query(
        `UPDATE driver_wallet_withdrawals SET provider_payout_id = $2,
        status = $3, bank_reference = $4,
        settled_at = CASE WHEN $3 IN ('SUCCEEDED', 'FAILED') THEN now() ELSE NULL END
        WHERE id = $1`,
        [
          row.id,
          payoutId,
          bankReference ? 'SUCCEEDED' : failed ? 'FAILED' : 'PROCESSING',
          bankReference,
        ],
      );
      if (this.walletNotices && balance) {
        return this.walletNotices.persist(
          manager, row.driver_id, row.id,
          bankReference ? 'wallet.withdrawal_succeeded' : 'wallet.withdrawal_released',
          amount, balance.availableVnd,
        );
      }
    });
    if (notices) await this.walletNotices?.enqueue(notices);
  }
}
