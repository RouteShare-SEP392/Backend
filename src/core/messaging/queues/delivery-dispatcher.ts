import { Channel, Message } from 'amqplib';
import { MessagePublisher } from '../interfaces/message-publisher.interface';
import { retryDestination } from '../services/delivery-policy.service';
import { PermanentMessageError } from '../contracts/event-envelope';
import { Logger } from '@nestjs/common';
export class DeliveryDispatcher {
    private readonly logger = new Logger(DeliveryDispatcher.name);
    constructor(private readonly channel: Channel, private readonly publisher: MessagePublisher) { }
    async handle(queue: string, msg: Message, handler: (event: unknown) => Promise<void>): Promise<void> {
        let context: Record<string, unknown> = { consumer: queue, attempt: Number(msg.properties.headers?.retryAttempt ?? 0) };
        try {
            let event: unknown;
            try {
                event = JSON.parse(msg.content.toString());
                const value = event as Record<string, unknown>;
                const safeId = (id: unknown) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : undefined;
                context = { ...context, eventId: safeId(value?.eventId), correlationId: safeId(value?.correlationId), bookingId: safeId(value?.aggregateId) };
            }
            catch {
                throw new PermanentMessageError('JSON không hợp lệ.');
            }
            await handler(event);
            this.channel.ack(msg);
            this.logger.log(JSON.stringify({ ...context, result: 'COMPLETED' }));
        }
        catch (error) {
            const headers = msg.properties.headers ?? {}, attempt = Number(headers.retryAttempt ?? 0);
            const target = retryDestination(queue, attempt, error);
            // If publication fails, caller closes channel: broker recovers the unacked original.
            await this.publisher.publishBytes('', target, msg.content, msg.properties.messageId ?? 'invalid', {
                ...headers, retryAttempt: Number.isInteger(attempt) ? attempt + 1 : 4, errorCategory: error instanceof PermanentMessageError ? 'PERMANENT' : 'TRANSIENT'
            });
            this.channel.ack(msg);
            this.logger.warn(JSON.stringify({ ...context, result: target.endsWith('.dlq') ? 'DEAD_LETTERED' : 'RETRY_SCHEDULED' }));
        }
    }
}
