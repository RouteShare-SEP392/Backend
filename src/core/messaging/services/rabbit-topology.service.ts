import { Channel } from 'amqplib';
import { BOOKING_EXCHANGE, QUEUES, RETRY_DELAYS } from '../contracts/messaging.constants';
export async function declareTopology(ch: Channel): Promise<void> {
    await ch.assertExchange(BOOKING_EXCHANGE, 'topic', { durable: true });
    for (const queue of QUEUES) {
        const base = { 'x-queue-type': 'quorum', 'x-overflow': 'reject-publish', 'x-delivery-limit': -1 };
        await ch.assertQueue(queue, { durable: true, arguments: base });
        await ch.bindQueue(queue, BOOKING_EXCHANGE, 'booking.*');
        await ch.assertQueue(`${queue}.dlq`, { durable: true, arguments: base });
        for (const delay of RETRY_DELAYS)
            await ch.assertQueue(`${queue}.retry.${delay}`, { durable: true, arguments: { ...base,
                    'x-message-ttl': delay, 'x-dead-letter-exchange': '', 'x-dead-letter-routing-key': queue,
                    'x-dead-letter-strategy': 'at-least-once' } });
    }
}
