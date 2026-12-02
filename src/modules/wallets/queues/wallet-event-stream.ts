import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export interface WalletOutboxEvent {
  event_id: string;
  event_type: string;
  payload: Record<string, unknown>;
}

export const WALLET_FINANCIAL_EVENT_STREAM =
  'routeshare:wallet:financial-events:v1';

@Injectable()
export class WalletEventStream implements OnModuleDestroy {
  private client?: Redis;

  constructor(private readonly config: ConfigService) {}

  async publish(event: WalletOutboxEvent): Promise<string> {
    if (!this.client) {
      this.client = new Redis({
        host: this.config.get<string>('REDIS_HOST', 'localhost'),
        port: Number(this.config.get('REDIS_PORT', 6379)),
        lazyConnect: true,
        commandTimeout: 3000,
        connectTimeout: 3000,
        maxRetriesPerRequest: 0,
        retryStrategy: (attempt) => Math.min(attempt * 250, 5000),
        autoResendUnfulfilledCommands: false,
      });
      this.client.on('error', () => {});
    }
    return this.client.xadd(
      WALLET_FINANCIAL_EVENT_STREAM,
      '*',
      'event_id',
      event.event_id,
      'event_type',
      event.event_type,
      'payload',
      JSON.stringify(event.payload),
    );
  }

  onModuleDestroy(): void {
    this.client?.disconnect();
  }
}
