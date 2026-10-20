import { Channel } from 'amqplib';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { QUEUES } from '../contracts/messaging.constants';
import { MessagePublisher } from '../interfaces/message-publisher.interface';
export class MessageReplay {
    constructor(private readonly db: DataSource, private readonly channel: Channel, private readonly publisher: MessagePublisher) { }
    async replay(input: {
        sourceQueue: string;
        eventId: string;
        operatorId: string;
        reason: string;
        limit: number;
    }) {
        if (!QUEUES.some(q => `${q}.dlq` === input.sourceQueue) || !input.reason?.trim() || input.reason.length > 500 ||
            !Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100 || !/^[a-f0-9-]{36}$/i.test(input.eventId))
            throw new Error('Yêu cầu phát lại không hợp lệ.');
        const [user] = await this.db.query('SELECT role,status FROM users WHERE id=$1', [input.operatorId]);
        if (user?.role !== 'ADMIN' || user.status !== 'ACTIVE')
            throw new Error('Bạn không có quyền phát lại sự kiện.');
        const replayId = randomUUID();
        await this.db.query('INSERT INTO message_replays(id,source_queue,event_id,operator_id,reason) VALUES($1,$2,$3,$4,$5)', [replayId, input.sourceQueue, input.eventId, input.operatorId, input.reason]);
        const held = [];
        let found = false;
        try {
            for (let i = 0; i < input.limit; i++) {
                const msg = await this.channel.get(input.sourceQueue, { noAck: false });
                if (!msg)
                    break;
                if (msg.properties.messageId !== input.eventId) {
                    held.push(msg);
                    continue;
                }
                await this.publisher.publishBytes('', input.sourceQueue.slice(0, -4), msg.content, input.eventId, { ...msg.properties.headers, retryAttempt: 0, replayId });
                this.channel.ack(msg);
                found = true;
                break;
            }
            await this.db.query('UPDATE message_replays SET outcome=$2 WHERE id=$1', [replayId, found ? 'REPUBLISHED' : 'NOT_FOUND']);
            return { replayId, found };
        }
        finally {
            for (const msg of held)
                this.channel.nack(msg, false, true);
        }
    }
}
