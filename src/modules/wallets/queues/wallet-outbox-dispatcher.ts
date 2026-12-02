import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { WalletEventStream, WalletOutboxEvent } from './wallet-event-stream';

@Injectable()
export class WalletOutboxDispatcher {
  constructor(
    private readonly db: DataSource,
    private readonly stream: WalletEventStream,
  ) {}

  async dispatch(): Promise<void> {
    const token = randomUUID();
    const events: WalletOutboxEvent[] = await this.db.query(
      `WITH candidates AS (
         SELECT event_id FROM driver_wallet_outbox
         WHERE published_at IS NULL
           AND (lease_until IS NULL OR lease_until <= clock_timestamp())
         ORDER BY created_at, event_id
         LIMIT 16 FOR UPDATE SKIP LOCKED
       ), claimed AS (
         UPDATE driver_wallet_outbox AS event
         SET lease_token = $1, lease_until = clock_timestamp() + interval '30 seconds'
         FROM candidates WHERE event.event_id = candidates.event_id
         RETURNING event.event_id, event.event_type, event.payload
       )
       SELECT * FROM claimed`,
      [token],
    );

    const results = await Promise.allSettled(
      events.map(async (event) => {
        await this.stream.publish(event);
        await this.db.query(
          `UPDATE driver_wallet_outbox
         SET published_at = clock_timestamp(), lease_token = NULL, lease_until = NULL
         WHERE event_id = $1 AND lease_token = $2 AND published_at IS NULL`,
          [event.event_id, token],
        );
      }),
    );
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
}
