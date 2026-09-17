import { EventEmitter2 } from '@nestjs/event-emitter';
import { InMemoryEventBusAdapter } from './in-memory-event-bus.adapter';
import { DomainEvent } from '../domain-event.base';

class MockEvent extends DomainEvent {
  readonly eventName = 'mock.event';
  constructor(public readonly payload: string) {
    super();
  }
}

describe('InMemoryEventBusAdapter', () => {
  let adapter: InMemoryEventBusAdapter;
  let eventEmitter: jest.Mocked<EventEmitter2>;

  beforeEach(() => {
    eventEmitter = {
      emitAsync: jest.fn().mockResolvedValue([]),
    } as any;
    adapter = new InMemoryEventBusAdapter(eventEmitter);
  });

  it('should publish a single domain event via emitAsync', async () => {
    const event = new MockEvent('hello');
    await adapter.publish(event);

    expect(eventEmitter.emitAsync).toHaveBeenCalledTimes(1);
    expect(eventEmitter.emitAsync).toHaveBeenCalledWith('mock.event', event);
  });

  it('should publish all domain events sequentially via publishAll', async () => {
    const event1 = new MockEvent('first');
    const event2 = new MockEvent('second');

    await adapter.publishAll([event1, event2]);

    expect(eventEmitter.emitAsync).toHaveBeenCalledTimes(2);
    expect(eventEmitter.emitAsync).toHaveBeenNthCalledWith(1, 'mock.event', event1);
    expect(eventEmitter.emitAsync).toHaveBeenNthCalledWith(2, 'mock.event', event2);
  });
});
