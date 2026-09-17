import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, Injectable } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { EventsModule } from './events.module';
import { IEventBus } from './interfaces/event-bus.interface';
import { EVENT_BUS_TOKEN } from './constants/events.constants';
import { DomainEvent } from './domain-event.base';

class OrderPlacedEvent extends DomainEvent {
  readonly eventName = 'order.placed';
  constructor(public readonly orderId: string) {
    super(orderId);
  }
}

@Injectable()
class OrderPlacedListener {
  public handledEvents: OrderPlacedEvent[] = [];

  @OnEvent('order.placed')
  async handle(event: OrderPlacedEvent) {
    this.handledEvents.push(event);
  }
}

describe('EventsModule Integration', () => {
  let app: INestApplication;
  let eventBus: IEventBus;
  let listener: OrderPlacedListener;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [EventsModule],
      providers: [OrderPlacedListener],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();

    eventBus = app.get<IEventBus>(EVENT_BUS_TOKEN);
    listener = app.get<OrderPlacedListener>(OrderPlacedListener);
  });

  afterAll(async () => {
    await app.close();
  });

  it('should publish event through IEventBus and receive in OnEvent listener', async () => {
    const event = new OrderPlacedEvent('order-999');
    await eventBus.publish(event);

    expect(listener.handledEvents).toHaveLength(1);
    expect(listener.handledEvents[0].orderId).toBe('order-999');
    expect(listener.handledEvents[0].eventId).toBe(event.eventId);
    expect(listener.handledEvents[0].occurredAt).toBeInstanceOf(Date);
  });
});
