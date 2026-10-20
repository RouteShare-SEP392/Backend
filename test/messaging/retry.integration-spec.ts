import { connect, ChannelModel, ConfirmChannel, Message } from 'amqplib';
import { randomUUID } from 'crypto';
import { RabbitMqPublisherAdapter } from '../../src/core/messaging/adapters/rabbitmq-publisher.adapter';
import { RabbitPublisherChannel } from '../../src/core/messaging/adapters/rabbit-publisher-channel';
import { declareTopology } from '../../src/core/messaging/services/rabbit-topology.service';
import { DeliveryDispatcher } from '../../src/core/messaging/queues/delivery-dispatcher';
import { PermanentMessageError } from '../../src/core/messaging/contracts/event-envelope';
import { QUEUES } from '../../src/core/messaging/contracts/messaging.constants';
import { fixtureEvent } from './test-events';
import { localBrokerUrl } from './local-fixture';
describe('RabbitMQ confirmed routing and DLQ', () => {
    let conn: ChannelModel, ch: ConfirmChannel;
    beforeAll(async () => { conn = await connect(localBrokerUrl()); ch = await conn.createConfirmChannel(); await declareTopology(ch); });
    afterAll(async () => { await ch?.close(); await conn?.close(); });
    it('rejects an unroutable publication even though the exchange confirms it', async () => {
        await expect(new RabbitMqPublisherAdapter(new RabbitPublisherChannel().bind(ch)).publish('', `missing-${randomUUID()}`, fixtureEvent())).rejects.toThrow();
    });
    it('parks invalid input immediately, preserves identity, and removes the original only after handoff', async () => {
        const q = QUEUES[0];
        await ch.purgeQueue(q);
        await ch.purgeQueue(`${q}.dlq`);
        const e = fixtureEvent();
        await new RabbitMqPublisherAdapter(new RabbitPublisherChannel().bind(ch)).publish('', q, e);
        const msg = await ch.get(q, { noAck: false }) as Message;
        expect(msg).toBeTruthy();
        await new DeliveryDispatcher(ch, new RabbitMqPublisherAdapter(new RabbitPublisherChannel().bind(ch))).handle(q, msg, async () => { throw new PermanentMessageError(); });
        const dead = await ch.get(`${q}.dlq`, { noAck: true });
        expect(dead).toBeTruthy();
        expect(JSON.parse((dead as Message).content.toString()).eventId).toBe(e.eventId);
        expect(await ch.get(q, { noAck: true })).toBe(false);
    });
    it('preserves the original when retry publication fails', async () => {
        const q = QUEUES[0];
        await ch.purgeQueue(q);
        await new RabbitMqPublisherAdapter(new RabbitPublisherChannel().bind(ch)).publish('', q, fixtureEvent());
        const msg = await ch.get(q, { noAck: false }) as Message;
        const fail = { publishBytes: async () => { throw new Error('handoff failed'); } };
        await expect(new DeliveryDispatcher(ch, fail as any).handle(q, msg, async () => { throw new Error(); })).rejects.toThrow('handoff failed');
        await ch.close();
        ch = await conn.createConfirmChannel();
        expect(await ch.get(q, { noAck: true })).toBeTruthy();
    });
});
