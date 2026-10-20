import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { localDatabase } from './local-fixture';
import { OutboxWriter } from '../../src/core/messaging/services/outbox-writer.service';
import { OutboxRelay } from '../../src/core/messaging/services/outbox-relay.service';
import { fixtureEvent } from './test-events';
describe('transactional outbox', () => {
    let db: DataSource;
    beforeAll(async () => { db = await localDatabase(); });
    afterAll(async () => { await db?.destroy(); });
    it('rolls back an event with its business transaction', async () => {
        await expect(db.transaction(async (m) => { await new OutboxWriter().append(m, fixtureEvent()); throw new Error('abort'); })).rejects.toThrow('abort');
        expect(await db.query('SELECT * FROM outbox_events')).toHaveLength(0);
    });
    it('retains events on publish failure and only marks accepted rows', async () => {
        const e = fixtureEvent();
        await db.transaction(m => new OutboxWriter().append(m, e));
        const fail = { publish: async () => { throw new Error('offline'); } };
        await new OutboxRelay(db, fail).flushBatch(randomUUID());
        const [row] = await db.query('SELECT * FROM outbox_events WHERE event_id=$1', [e.eventId]);
        expect(row.published_at).toBeNull();
        expect(row.attempts).toBe(1);
        await db.query('UPDATE outbox_events SET next_attempt_at=clock_timestamp()');
        const seen: string[] = [];
        await new OutboxRelay(db, { publish: async (_ex, _key, event) => { seen.push(event.eventId); } }).flushBatch(randomUUID());
        expect(seen).toEqual([e.eventId]);
        expect((await db.query('SELECT published_at FROM outbox_events WHERE event_id=$1', [e.eventId]))[0].published_at).not.toBeNull();
    });
    it('fences stale workers and allows a replacement to redeliver the same event', async () => {
        const e = fixtureEvent();
        await db.transaction(m => new OutboxWriter().append(m, e));
        const owner = randomUUID(), replacement = randomUUID();
        await new OutboxRelay(db, { publish: async () => {
                await db.query('UPDATE outbox_events SET lease_owner=$2,lease_until=clock_timestamp()-interval \'1 second\' WHERE event_id=$1', [e.eventId, replacement]);
            } }).flushBatch(owner);
        expect((await db.query('SELECT published_at FROM outbox_events WHERE event_id=$1', [e.eventId]))[0].published_at).toBeNull();
        const seen: string[] = [];
        await new OutboxRelay(db, { publish: async (_exchange, _key, event) => { seen.push(event.eventId); } }).flushBatch(replacement);
        expect(seen).toEqual([e.eventId]);
    });
    it('does not publish a live lease twice across concurrent relay workers', async () => {
        const e = fixtureEvent();
        await db.transaction(m => new OutboxWriter().append(m, e));
        const seen: string[] = [];
        const relay = new OutboxRelay(db, { publish: async (_exchange, _key, event) => { seen.push(event.eventId); await new Promise(r => setTimeout(r, 50)); } });
        await Promise.all([relay.flushBatch(randomUUID()), relay.flushBatch(randomUUID())]);
        expect(seen).toEqual([e.eventId]);
    });
});
