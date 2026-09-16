import * as crypto from 'crypto';

export abstract class DomainEvent {
  readonly eventId: string;
  readonly occurredAt: Date;
  abstract readonly eventName: string;
  readonly aggregateId?: string;
  readonly metadata?: Record<string, any>;

  constructor(aggregateId?: string, metadata?: Record<string, any>) {
    this.eventId = crypto.randomUUID();
    this.occurredAt = new Date();
    this.aggregateId = aggregateId;
    this.metadata = metadata;
  }
}
