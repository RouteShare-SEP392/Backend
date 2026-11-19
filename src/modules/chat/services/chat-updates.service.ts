import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter, on } from 'node:events';
import Redis from 'ioredis';

const CHANNEL = 'routeshare:booking-chat:changed';

@Injectable()
export class ChatUpdatesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatUpdatesService.name);
  private readonly signals = new EventEmitter().setMaxListeners(0);
  private publisher?: Redis;
  private subscriber?: Redis;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    this.publisher = new Redis({
      host: this.config.get('REDIS_HOST', 'localhost'),
      port: Number(this.config.get('REDIS_PORT', 6379)),
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      lazyConnect: true,
    });
    this.subscriber = this.publisher.duplicate({ enableOfflineQueue: true });
    for (const client of [this.publisher, this.subscriber]) client.on('error', () => {});
    this.subscriber.on('message', (channel, key) => {
      if (channel === CHANNEL) this.signals.emit(key);
    });
    void this.publisher.connect().catch(() => this.logger.warn('Không thể kết nối cập nhật chat.'));
    void this.subscriber.subscribe(CHANNEL).catch(() => this.logger.warn('Không thể đăng ký cập nhật chat.'));
  }

  onModuleDestroy(): void {
    this.publisher?.disconnect();
    this.subscriber?.disconnect();
  }

  notify(bookingId: string): void {
    this.signals.emit(bookingId);
    void this.publisher?.publish(CHANNEL, bookingId).catch(() =>
      this.logger.warn('Không thể phát cập nhật chat qua Redis.'),
    );
  }

  listen(bookingId: string, signal: AbortSignal) {
    return on(this.signals, bookingId, { signal });
  }
}
