import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { WalletPayoutWorker } from './wallet-payout.worker';
import { WalletTopupReconciliationWorker } from './wallet-topup-reconciliation.worker';

export const WALLET_WORK_QUEUE = 'wallet-work';
type WalletWork = 'reconcile-topups' | 'process-payouts';

@Processor(WALLET_WORK_QUEUE)
export class WalletWorkProcessor extends WorkerHost {
  constructor(
    private readonly payouts: WalletPayoutWorker,
    private readonly topups: WalletTopupReconciliationWorker,
  ) {
    super();
  }

  async process(job: Job) {
    switch (job.name) {
      case 'reconcile-topups':
        return this.topups.checkDue();
      case 'process-payouts':
        return this.payouts.checkDue();
      default:
        throw new Error(`Unsupported wallet job ${job.name}`);
    }
  }
}

@Injectable()
export class WalletWorkScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WalletWorkScheduler.name);
  private timer?: ReturnType<typeof setInterval>;
  private recovery?: Promise<void>;

  constructor(
    @InjectQueue(WALLET_WORK_QUEUE) private readonly queue: Queue,
    private readonly db: DataSource,
    private readonly config: ConfigService,
  ) {}

  wakePayouts() {
    void this.enqueue('process-payouts').catch(() => {
      this.logger.warn(
        'Payout enqueue failed. PostgreSQL recovery will retry.',
      );
    });
  }

  wakeTopups() {
    void this.enqueue('reconcile-topups').catch(() => {
      this.logger.warn('Top-up enqueue failed. PostgreSQL recovery will retry.');
    });
  }

  onModuleInit() {
    const sweep = () => {
      if (this.recovery) return;
      this.recovery = this.recover()
        .catch(() => this.logger.warn('Wallet work recovery failed.'))
        .finally(() => {
          this.recovery = undefined;
        });
    };
    this.timer = setInterval(sweep, 10000);
    this.timer.unref();
    sweep();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.recovery;
  }

  async recover() {
    const collection = !!this.config.get<string>('PAYOS_COLLECTION_CLIENT_ID');
    const payout =
      !!this.config.get<string>('PAYOS_PAYOUT_CLIENT_ID') &&
      !!this.config.get<string>('PAYOS_PAYOUT_API_KEY');
    if (!collection && !payout) return;
    const [due] = await this.db.query(
      `SELECT
      $1 AND EXISTS (SELECT 1 FROM driver_wallet_topups WHERE credited_at IS NULL
          AND next_check_at <= now()) AS topup,
      $2 AND EXISTS (SELECT 1 FROM driver_wallet_withdrawals WHERE next_check_at <= now()
        AND (status = 'PROCESSING' OR (status = 'QUEUED' AND $3))) AS payout`,
      [
        collection,
        payout,
        this.config.get<string>('WALLET_PAYOUT_ENABLED') === 'true',
      ],
    );
    const pending = [];
    if (due.topup) pending.push(this.enqueue('reconcile-topups'));
    if (due.payout) pending.push(this.enqueue('process-payouts'));
    await Promise.all(pending);
  }

  private enqueue(name: WalletWork) {
    return this.queue.add(
      name,
      {},
      {
        jobId: name,
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }
}
