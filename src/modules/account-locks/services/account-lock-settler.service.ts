import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AccountLockService } from './account-lock.service';

export const ACCOUNT_LOCK_SCAN_MS = 30_000;

@Injectable()
export class AccountLockSettler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AccountLockSettler.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly locks: AccountLockService) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.scan(), ACCOUNT_LOCK_SCAN_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async scan(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.locks.settle();
    } catch {
      this.logger.warn('Chưa kiểm tra được các tài khoản chờ khoá; sẽ thử lại ở lượt sau.');
    } finally {
      this.running = false;
    }
  }
}
