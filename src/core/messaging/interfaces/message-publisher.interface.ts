import { DeliveryHeaders, EventEnvelope } from '../contracts/event-envelope';

export interface EventPublisher {
  publish(exchange: string, key: string, event: EventEnvelope, headers?: DeliveryHeaders): Promise<void>;
}

export interface MessagePublisher extends EventPublisher {
  publishBytes(exchange: string, key: string, body: Buffer, eventId: string, headers?: Record<string, unknown>): Promise<void>;
}
