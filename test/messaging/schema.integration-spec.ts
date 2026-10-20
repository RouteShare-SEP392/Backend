import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { localDatabase } from './local-fixture';
import { CreateBookingMessaging1792368000000 } from '../../src/core/database/migrations/1792368000000-CreateBookingMessaging';
describe('durable messaging schema', () => {
    let db: DataSource;
    beforeAll(async () => { db = await localDatabase(); });
    afterAll(async () => { await db?.destroy(); });
    it('rejects duplicate receipts and rolls back transaction effects', async () => {
        const id = randomUUID();
        await db.query('INSERT INTO message_receipts(consumer_name,event_id) VALUES ($1,$2)', ['inbox', id]);
        await expect(db.query('INSERT INTO message_receipts(consumer_name,event_id) VALUES ($1,$2)', ['inbox', id])).rejects.toThrow();
        await expect(db.transaction(async (m) => {
            await m.query('INSERT INTO message_receipts(consumer_name,event_id) VALUES ($1,$2)', ['rollback', id]);
            throw new Error('rollback');
        })).rejects.toThrow('rollback');
        expect((await db.query("SELECT * FROM message_receipts WHERE consumer_name='rollback'")).length).toBe(0);
    });
    it('reverses and reapplies only messaging tables', async () => {
        const runner = db.createQueryRunner();
        await runner.connect();
        try {
            await new CreateBookingMessaging1792368000000().down(runner);
            expect((await db.query("SELECT to_regclass('public.notifications') AS name"))[0].name).toBeNull();
            await new CreateBookingMessaging1792368000000().up(runner);
            expect(await db.query('SELECT * FROM notifications')).toHaveLength(0);
        }
        finally {
            await runner.release();
        }
    });
});
