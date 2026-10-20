import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { EventEnvelope, DeliveryHeaders } from '../contracts/event-envelope';
import { MessagePublisher } from '../interfaces/message-publisher.interface';
import { RabbitPublisherChannel } from './rabbit-publisher-channel';
@Injectable()
export class RabbitMqPublisherAdapter implements MessagePublisher {
    constructor(private readonly channels: RabbitPublisherChannel) { }
    async publish(exchange: string, key: string, event: EventEnvelope, headers: DeliveryHeaders = {}): Promise<void> {
        return this.publishBytes(exchange, key, Buffer.from(JSON.stringify(event)), event.eventId, { ...headers });
    }
    async publishBytes(exchange: string, key: string, body: Buffer, eventId: string, headers: Record<string, unknown> = {}): Promise<void> {
        const channel = this.channels.current();
        const publishId = randomUUID();
        await new Promise<void>((resolve, reject) => {
            let finished = false;
            const finish = (error?: Error) => {
                if (finished)
                    return;
                finished = true;
                clearTimeout(timer);
                channel.removeListener('return', returned);
                channel.removeListener('close', closed);
                error ? reject(error) : resolve();
            };
            const returned = (msg: any) => {
                if (msg.properties.correlationId === publishId)
                    finish(new Error('Không có queue nhận sự kiện.'));
            };
            const closed = () => finish(new Error('Kết nối broker đã đóng.'));
            const timer = setTimeout(() => finish(new Error('Hết thời gian xác nhận broker.')), 10000);
            channel.on('return', returned);
            channel.on('close', closed);
            try {
                channel.publish(exchange, key, body, { persistent: true, mandatory: true, messageId: eventId,
                    correlationId: publishId, contentType: 'application/json', headers }, error => finish(error));
            }
            catch {
                finish(new Error('Không thể gửi sự kiện.'));
            }
        });
    }
}
