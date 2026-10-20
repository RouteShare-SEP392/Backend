import { DataSource } from 'typeorm';
import { connect } from 'amqplib';
import { randomUUID } from 'crypto';
import { localBrokerUrl, localDatabase } from './local-fixture';
import { fixtureEvent } from './test-events';
import { MessageReplay } from '../../src/core/messaging/services/message-replay.service';
import { RabbitMqPublisherAdapter } from '../../src/core/messaging/adapters/rabbitmq-publisher.adapter';
import { RabbitPublisherChannel } from '../../src/core/messaging/adapters/rabbit-publisher-channel';
import { declareTopology } from '../../src/core/messaging/services/rabbit-topology.service';
describe('audited operator replay', () => {
    let db: DataSource, conn: any, ch: any;
    beforeAll(async () => {
        db = await localDatabase();
        await db.query("CREATE TABLE users(id uuid PRIMARY KEY,role text,status text DEFAULT 'ACTIVE')");
        conn = await connect(localBrokerUrl());
        ch = await conn.createConfirmChannel();
        await declareTopology(ch);
    });
    afterAll(async () => { await ch?.close(); await conn?.close(); await db?.destroy(); });
    it('requires admin and preserves the event ID when replaying', async () => {
        const admin = randomUUID(), e = fixtureEvent(), q = 'booking.notifications.v1';
        await db.query("INSERT INTO users(id,role) VALUES($1,'ADMIN')", [admin]);
        const publisher = new RabbitMqPublisherAdapter(new RabbitPublisherChannel().bind(ch)), svc = new MessageReplay(db, ch, publisher);
        const input = { sourceQueue: `${q}.dlq`, eventId: e.eventId, operatorId: randomUUID(), reason: 'retry after repair', limit: 10 };
        await expect(svc.replay(input)).rejects.toThrow();
        await db.query("UPDATE users SET status='SUSPENDED' WHERE id=$1", [admin]);
        await expect(svc.replay({ ...input, operatorId: admin })).rejects.toThrow();
        await db.query("UPDATE users SET status='ACTIVE' WHERE id=$1", [admin]);
        await ch.purgeQueue(q);
        await ch.purgeQueue(`${q}.dlq`);
        await publisher.publish('', `${q}.dlq`, e);
        expect((await svc.replay({ ...input, operatorId: admin })).found).toBe(true);
        const msg = await ch.get(q, { noAck: true });
        expect(msg.properties.messageId).toBe(e.eventId);
        expect(msg.properties.headers.retryAttempt).toBe(0);
        expect((await db.query('SELECT outcome FROM message_replays'))[0].outcome).toBe('REPUBLISHED');
    });
});
