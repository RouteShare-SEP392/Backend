import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { localDatabase } from './local-fixture';
import { fixtureEvent } from './test-events';
import { BookingNotificationService } from '../../src/modules/notifications/services/booking-notification.service';
import { PushDeliveryService } from '../../src/modules/notifications/services/push-delivery.service';
describe('per-device push completion', () => {
    let db: DataSource;
    beforeAll(async () => { db = await localDatabase(); await db.query('CREATE TABLE user_push_tokens(id uuid PRIMARY KEY,user_id uuid NOT NULL,token text UNIQUE NOT NULL)'); });
    afterAll(async () => { await db?.destroy(); });
    it('retries only transient targets and skips reassigned tokens', async () => {
        const e = fixtureEvent();
        await new BookingNotificationService(db).handle(e);
        const tokens = [randomUUID(), randomUUID()];
        for (let i = 0; i < 2; i++)
            await db.query('INSERT INTO user_push_tokens VALUES($1,$2,$3)', [tokens[i], e.payload.passengerId, `token${i}`]);
        const [row] = await db.query("SELECT envelope FROM outbox_events WHERE event_name='notification.push_requested'");
        const calls: string[][] = [];
        const gateway = { sendToTokens: async (ts: string[]) => { calls.push(ts); return ts.map(t => ({ token: t, status: t === 'token0' ? 'success' : 'transient' } as any)); } };
        const svc = new PushDeliveryService(db, gateway);
        await expect(svc.handle(row.envelope)).rejects.toThrow();
        expect(calls).toHaveLength(1);
        expect([...calls[0]].sort()).toEqual(['token0', 'token1']);
        await db.query('UPDATE user_push_tokens SET user_id=$1 WHERE id=$2', [randomUUID(), tokens[1]]);
        await svc.handle(row.envelope);
        await svc.handle(row.envelope);
        expect(calls).toHaveLength(1);
        expect((await db.query("SELECT status FROM push_deliveries ORDER BY status")).map(r => r.status)).toEqual(['SENT', 'SKIPPED_OWNERSHIP']);
    });
    it('completes invalid tokens without retry and does not capture newly registered devices on redelivery', async () => {
        const e = fixtureEvent();
        await new BookingNotificationService(db).handle(e);
        const token = randomUUID();
        await db.query('INSERT INTO user_push_tokens VALUES($1,$2,$3)', [token, e.payload.passengerId, 'invalid-device']);
        const [row] = await db.query("SELECT envelope FROM outbox_events WHERE aggregate_id=$1 AND event_name='notification.push_requested'", [e.aggregateId]);
        let sends = 0;
        const svc = new PushDeliveryService(db, { sendToTokens: async (tokens) => { sends++; return tokens.map(token => ({ token, status: 'invalid' as const })); } });
        await svc.handle(row.envelope);
        expect(await db.query('SELECT * FROM user_push_tokens WHERE id=$1', [token])).toHaveLength(0);
        await db.query('INSERT INTO user_push_tokens VALUES($1,$2,$3)', [randomUUID(), e.payload.passengerId, 'new-device']);
        await svc.handle(row.envelope);
        expect(sends).toBe(1);
    });
});
