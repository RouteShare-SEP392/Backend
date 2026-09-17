import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { IEventBus } from '../interfaces/event-bus.interface';
import { DomainEvent } from '../domain-event.base';

@Injectable()
export class InMemoryEventBusAdapter implements IEventBus {
  constructor(private readonly eventEmitter: EventEmitter2) {}

  async publish<T extends DomainEvent>(event: T): Promise<void> {
    await this.eventEmitter.emitAsync(event.eventName, event);
  }

  async publishAll(events: DomainEvent[]): Promise<void> {
    for (const event of events) {
      await this.publish(event);
    }
  }
}
