import { DataSource } from 'typeorm';
import { CreateBookingMessaging1792368000000 } from '../../src/core/database/migrations/1792368000000-CreateBookingMessaging';
export function localBrokerUrl(): string {
    const raw = process.env.MESSAGING_TEST_AMQP_URL;
    if (!raw)
        throw new Error('Explicit MESSAGING_TEST_AMQP_URL required.');
    const url = new URL(raw);
    if (url.protocol !== 'amqp:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        url.port !== '5690' || url.pathname !== '/booking' || url.search || url.hash)
        throw new Error('Only the isolated local messaging test broker is allowed.');
    return raw;
}
export async function localDatabase(): Promise<DataSource> {
    const raw = process.env.MESSAGING_TEST_DB_URL;
    if (!raw)
        throw new Error('Explicit MESSAGING_TEST_DB_URL required; .env is never loaded.');
    const url = new URL(raw);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/routeshare_messaging_test' || url.search || url.hash || url.port !== '55439')
        throw new Error('Only isolated local messaging test databases are allowed.');
    const db = await new DataSource({ type: 'postgres', url: raw, entities: [], synchronize: false }).initialize();
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    const runner = db.createQueryRunner();
    await runner.connect();
    try {
        await new CreateBookingMessaging1792368000000().up(runner);
    }
    finally {
        await runner.release();
    }
    return db;
}
