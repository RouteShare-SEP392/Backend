# Event-Driven Architecture Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Establish the Core Event-Driven infrastructure (`IEventBus`, `InMemoryEventBusAdapter` via `@nestjs/event-emitter`, base `DomainEvent`, and `EventsModule`) in the RouteShare NestJS Modular Monolith backend.

**Architecture:** Event Bus Abstraction Pattern. Domain services publish events through `IEventBus`. In-memory `EventEmitter2` handles asynchronous dispatching without cloud dependency or additional AWS cost, while remaining pluggable for AWS EventBridge in the future.

**Tech Stack:** NestJS v11, `@nestjs/event-emitter`, TypeScript, Jest.

**Spec:** `docs/specs/2026-09-16-event-driven-architecture-design.md`

## Global Constraints

- Backend remains a Modular Monolith; do not split into microservices.
- No external message broker (Kafka/RabbitMQ) or AWS EventBridge cloud resources required at this stage; run strictly in-memory.
- Strictly follow TDD: tests written and confirmed failing before implementation.
- Preserve 100% test pass rate across all existing 4 test suites.

---

### Task 1: Install `@nestjs/event-emitter` & Base `DomainEvent`

**Files:**
- Create: `src/core/events/domain-event.base.ts`
- Test: `src/core/events/domain-event.base.spec.ts`

**Interfaces:**
- Produces: `abstract class DomainEvent` with `readonly eventId: string`, `readonly occurredAt: Date`, `abstract readonly eventName: string`, `readonly aggregateId?: string`, `readonly metadata?: Record<string, any>`.

- [ ] **Step 1: Install dependency `@nestjs/event-emitter`**

Run:
```bash
npm install @nestjs/event-emitter
```

- [ ] **Step 2: Write failing unit test for `DomainEvent`**

Create `src/core/events/domain-event.base.spec.ts`:
```typescript
import { DomainEvent } from './domain-event.base';

class TestDomainEvent extends DomainEvent {
  readonly eventName = 'test.event';
  constructor(aggregateId?: string, metadata?: Record<string, any>) {
    super(aggregateId, metadata);
  }
}

describe('DomainEvent Base Class', () => {
  it('should auto-generate eventId as UUID and set occurredAt timestamp', () => {
    const event = new TestDomainEvent('user-123', { source: 'test' });

    expect(event.eventId).toBeDefined();
    expect(typeof event.eventId).toBe('string');
    expect(event.eventId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(event.occurredAt).toBeInstanceOf(Date);
    expect(event.aggregateId).toBe('user-123');
    expect(event.metadata).toEqual({ source: 'test' });
    expect(event.eventName).toBe('test.event');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run:
```bash
npx jest src/core/events/domain-event.base.spec.ts
```
Expected: FAIL (`Cannot find module './domain-event.base'`)

- [ ] **Step 4: Write minimal implementation for `DomainEvent`**

Create `src/core/events/domain-event.base.ts`:
```typescript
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
```

- [ ] **Step 5: Run test to verify it passes**

Run:
```bash
npx jest src/core/events/domain-event.base.spec.ts
```
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/core/events/domain-event.base.ts src/core/events/domain-event.base.spec.ts
git commit -m "feat(core): add DomainEvent base class and install @nestjs/event-emitter"
```

---

### Task 2: Event Bus Interface & Constants

**Files:**
- Create: `src/core/events/constants/events.constants.ts`
- Create: `src/core/events/interfaces/event-bus.interface.ts`
- Create: `src/core/events/index.ts`

**Interfaces:**
- Consumes: `DomainEvent` from `src/core/events/domain-event.base.ts`
- Produces: `EVENT_BUS_TOKEN = 'IEventBus'`, `interface IEventBus { publish<T extends DomainEvent>(event: T): Promise<void>; publishAll(events: DomainEvent[]): Promise<void>; }`

- [ ] **Step 1: Create events constants**

Create `src/core/events/constants/events.constants.ts`:
```typescript
export const EVENT_BUS_TOKEN = 'IEventBus';
```

- [ ] **Step 2: Create `IEventBus` interface**

Create `src/core/events/interfaces/event-bus.interface.ts`:
```typescript
import { DomainEvent } from '../domain-event.base';

export interface IEventBus {
  publish<T extends DomainEvent>(event: T): Promise<void>;
  publishAll(events: DomainEvent[]): Promise<void>;
}
```

- [ ] **Step 3: Create index barrel export**

Create `src/core/events/index.ts`:
```typescript
export * from './domain-event.base';
export * from './constants/events.constants';
export * from './interfaces/event-bus.interface';
```

- [ ] **Step 4: Verify compilation**

Run:
```bash
npx tsc --noEmit
```
Expected: PASS with 0 errors.

- [ ] **Step 5: Commit**

```bash
git add src/core/events/constants/events.constants.ts src/core/events/interfaces/event-bus.interface.ts src/core/events/index.ts
git commit -m "feat(core): define IEventBus interface and event constants"
```

---

### Task 3: In-Memory Event Bus Adapter

**Files:**
- Create: `src/core/events/adapters/in-memory-event-bus.adapter.ts`
- Test: `src/core/events/adapters/in-memory-event-bus.adapter.spec.ts`

**Interfaces:**
- Consumes: `IEventBus`, `DomainEvent`, `EventEmitter2` from `@nestjs/event-emitter`
- Produces: `class InMemoryEventBusAdapter implements IEventBus`

- [ ] **Step 1: Write failing unit test for `InMemoryEventBusAdapter`**

Create `src/core/events/adapters/in-memory-event-bus.adapter.spec.ts`:
```typescript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```bash
npx jest src/core/events/adapters/in-memory-event-bus.adapter.spec.ts
```
Expected: FAIL (`Cannot find module './in-memory-event-bus.adapter'`)

- [ ] **Step 3: Write minimal implementation for `InMemoryEventBusAdapter`**

Create `src/core/events/adapters/in-memory-event-bus.adapter.ts`:
```typescript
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
```

- [ ] **Step 4: Update barrel export in `src/core/events/index.ts`**

Append to `src/core/events/index.ts`:
```typescript
export * from './adapters/in-memory-event-bus.adapter';
```

- [ ] **Step 5: Run test to verify it passes**

Run:
```bash
npx jest src/core/events/adapters/in-memory-event-bus.adapter.spec.ts
```
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/core/events/adapters/in-memory-event-bus.adapter.ts src/core/events/adapters/in-memory-event-bus.adapter.spec.ts src/core/events/index.ts
git commit -m "feat(core): implement InMemoryEventBusAdapter using EventEmitter2"
```

---

### Task 4: Core `EventsModule`, `AppModule` Integration & E2E Integration Test

**Files:**
- Create: `src/core/events/events.module.ts`
- Modify: `src/app.module.ts`
- Test: `test/events.integration-spec.ts`

**Interfaces:**
- Consumes: `EVENT_BUS_TOKEN`, `InMemoryEventBusAdapter`, `EventEmitterModule`
- Produces: `@Global() class EventsModule` exported to `AppModule`

- [ ] **Step 1: Create `EventsModule`**

Create `src/core/events/events.module.ts`:
```typescript
import { Global, Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { EVENT_BUS_TOKEN } from './constants/events.constants';
import { InMemoryEventBusAdapter } from './adapters/in-memory-event-bus.adapter';

@Global()
@Module({
  imports: [
    EventEmitterModule.forRoot({
      wildcard: false,
      delimiter: '.',
      maxListeners: 20,
      verboseMemoryLeak: true,
      ignoreErrors: false,
    }),
  ],
  providers: [
    {
      provide: EVENT_BUS_TOKEN,
      useClass: InMemoryEventBusAdapter,
    },
  ],
  exports: [EVENT_BUS_TOKEN],
})
export class EventsModule {}
```

- [ ] **Step 2: Export `EventsModule` in `src/core/events/index.ts`**

Append to `src/core/events/index.ts`:
```typescript
export * from './events.module';
```

- [ ] **Step 3: Register `EventsModule` in `src/app.module.ts`**

Update `src/app.module.ts`:
```typescript
import { Module } from '@nestjs/common';
import { AppConfigModule } from './core/config/config.module';
import { DatabaseModule } from './core/database/database.module';
import { AppGraphQLModule } from './core/graphql/graphql.module';
import { EventsModule } from './core/events/events.module';
import { UsersModule } from './modules/users/users.module';
import { AuthModule } from './modules/auth/auth.module';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    AppGraphQLModule,
    EventsModule,
    UsersModule,
    AuthModule,
  ],
})
export class AppModule {}
```

- [ ] **Step 4: Write integration test for end-to-end event publish & handle**

Create `test/events.integration-spec.ts`:
```typescript
import { Test, TestingModule } from '@nestjs/testing';
import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { EventsModule, IEventBus, EVENT_BUS_TOKEN, DomainEvent } from '../src/core/events';

class OrderPlacedEvent extends DomainEvent {
  readonly eventName = 'order.placed';
  constructor(public readonly orderId: string) {
    super(orderId);
  }
}

@Injectable()
class OrderPlacedListener {
  public handledEvents: OrderPlacedEvent[] = [];

  @OnEvent('order.placed', { async: true })
  handle(event: OrderPlacedEvent) {
    this.handledEvents.push(event);
  }
}

describe('EventsModule Integration', () => {
  let moduleRef: TestingModule;
  let eventBus: IEventBus;
  let listener: OrderPlacedListener;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [EventsModule],
      providers: [OrderPlacedListener],
    }).compile();

    await moduleRef.init();

    eventBus = moduleRef.get<IEventBus>(EVENT_BUS_TOKEN);
    listener = moduleRef.get<OrderPlacedListener>(OrderPlacedListener);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it('should publish event through IEventBus and receive in OnEvent listener', async () => {
    const event = new OrderPlacedEvent('order-999');
    await eventBus.publish(event);

    expect(listener.handledEvents).toHaveLength(1);
    expect(listener.handledEvents[0].orderId).toBe('order-999');
    expect(listener.handledEvents[0].eventId).toBe(event.eventId);
  });
});
```

- [ ] **Step 5: Run integration test**

Run:
```bash
npx jest test/events.integration-spec.ts
```
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/core/events/events.module.ts src/core/events/index.ts src/app.module.ts test/events.integration-spec.ts
git commit -m "feat(core): integrate EventsModule into AppModule and add integration test"
```

---

### Task 5: Full Verification & Sync Living Documentation

**Files:**
- Modify: `ROUTESHARE_MASTER_CONTEXT.md` (root & `Backend/ROUTESHARE_MASTER_CONTEXT.md`)

- [ ] **Step 1: Run full test suite**

Run:
```bash
npm test
```
Expected: PASS (All test suites passing).

- [ ] **Step 2: Run build**

Run:
```bash
npm run build
```
Expected: PASS (Zero compiler/type errors).

- [ ] **Step 3: Update `ROUTESHARE_MASTER_CONTEXT.md`**

Record the Event Infrastructure implementation (`src/core/events/`, `IEventBus`, `InMemoryEventBusAdapter`) in `ROUTESHARE_MASTER_CONTEXT.md` under Section 49 & 50.

- [ ] **Step 4: Commit & Push**

```bash
git add ROUTESHARE_MASTER_CONTEXT.md
git commit -m "docs: sync living document with implemented core event bus infrastructure"
git push origin main
```
