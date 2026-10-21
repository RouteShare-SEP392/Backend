import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PendingBookingExpiryService } from './pending-booking-expiry.service';

@Injectable()
export class BookingExpiryPoller implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BookingExpiryPoller.name);
  private stopped = false;
  private expiryTimer?: NodeJS.Timeout;
  constructor(private readonly expiry: PendingBookingExpiryService) {}

  onModuleInit(): void {
    this.stopped = false;
    void this.pollExpiry();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
  }

  private async pollExpiry(): Promise<void> {
    try { await this.expiry.processBatch(50); }
    catch (error) { this.logger.error('Không thể quét yêu cầu đặt chỗ hết hạn.', error); }
    if (!this.stopped) this.expiryTimer = setTimeout(() => void this.pollExpiry(), 30000);
  }
}
