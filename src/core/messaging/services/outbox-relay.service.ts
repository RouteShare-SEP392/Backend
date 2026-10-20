import { DataSource } from 'typeorm';
import { EventPublisher } from '../interfaces/message-publisher.interface';
import { routeFor } from '../contracts/messaging.constants';
export class OutboxRelay {
    constructor(private readonly db: DataSource, private readonly publisher: EventPublisher) { }
    async flushBatch(workerId: string): Promise<number> {
        const [rows] = await this.db.transaction(m => m.query(`WITH eligible AS (
      SELECT event_id FROM outbox_events WHERE published_at IS NULL AND next_attempt_at<=clock_timestamp()
      AND (lease_until IS NULL OR lease_until<clock_timestamp()) ORDER BY created_at
      FOR UPDATE SKIP LOCKED LIMIT 50)
      UPDATE outbox_events o SET lease_owner=$1,lease_until=clock_timestamp()+interval '30 seconds'
      FROM eligible e WHERE o.event_id=e.event_id RETURNING o.*`, [workerId]));
        let sent = 0;
        for (const row of rows) {
            try {
                // Lease renewal fences expired batches before slow publication.
                const claim = await this.db.query(`UPDATE outbox_events SET lease_until=clock_timestamp()+interval '30 seconds'
          WHERE event_id=$1 AND lease_owner=$2 AND published_at IS NULL RETURNING event_id`, [row.event_id, workerId]);
                if (!claim[1])
                    continue;
                await this.publisher.publish(routeFor(row.event_name), row.event_name, row.envelope);
                const result = await this.db.query(`UPDATE outbox_events SET published_at=clock_timestamp(),lease_owner=NULL,lease_until=NULL,last_error=NULL
          WHERE event_id=$1 AND lease_owner=$2 RETURNING event_id`, [row.event_id, workerId]);
                sent += result[1];
            }
            catch {
                await this.db.query(`UPDATE outbox_events SET attempts=attempts+1,last_error='PUBLISH_FAILED',lease_owner=NULL,lease_until=NULL,
          next_attempt_at=clock_timestamp()+make_interval(secs=>LEAST(300,power(2,LEAST(attempts+1,9)))::int)
          WHERE event_id=$1 AND lease_owner=$2`, [row.event_id, workerId]);
            }
        }
        return sent;
    }
}
