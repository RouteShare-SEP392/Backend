import { DataSource } from 'typeorm';
export class MessagingHealth {
    ready = false;
    constructor(private readonly db: DataSource) { }
    async snapshot() {
        const [row] = await this.db.query(`SELECT count(*)::int AS pending,
      COALESCE(EXTRACT(EPOCH FROM clock_timestamp()-MIN(created_at)),0)::float AS age FROM outbox_events WHERE published_at IS NULL`);
        return { ready: this.ready, pendingOutbox: row.pending, oldestOutboxAgeSeconds: row.age };
    }
}
