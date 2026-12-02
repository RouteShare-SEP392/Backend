import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WalletOutboxDispatcher } from './wallet-outbox-dispatcher';

@Injectable()
export class WalletOutboxWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WalletOutboxWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;

  constructor(
    private readonly config: ConfigService,
    private readonly dispatcher: WalletOutboxDispatcher,
  ) {}

  onModuleInit(): void {
    if (this.config.get<string>('WALLET_OUTBOX_ENABLED') !== 'true') return;
    this.timer = setInterval(() => {
      if (this.active) return;
      this.active = this.dispatcher
        .dispatch()
        .catch(() =>
          this.logger.warn(
            'Wallet outbox dispatch failed; unconfirmed events will retry.',
          ),
        )
        .finally(() => {
          this.active = undefined;
        });
    }, 1000);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.active;
  }
}
