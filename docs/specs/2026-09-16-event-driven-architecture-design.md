# RouteShare Backend — Event-Driven Architecture Specification

**Status**: Approved  
**Author**: RouteShare Tech Lead / Core Team  
**Date**: 2026-09-16  
**Scope**: Backend Modular Monolith Event Infrastructure & Domain Event Conventions  

---

## 1. Context & Motivation

RouteShare is an AI-assisted, stop-based carpooling platform built as a **Modular Monolith** with NestJS, GraphQL (Code-First), TypeORM, and PostgreSQL on AWS RDS.

As documented in `ROUTESHARE_MASTER_CONTEXT.md` (Sections 7, 8, 49, 50) and `AGENTS.md`, the platform utilizes an internal **Event-Driven Architecture** to decouple core domain logic (Trips, Bookings) from asynchronous side effects (Notifications, Wallets, Audit Logs, SOS alerting).

### Constraints & Pragmatic Decisions:
1. **Infrastructure Constraint**: Only AWS RDS PostgreSQL is provisioned. No AWS EventBridge or SQS is provisioned or required at this stage to avoid cloud costs, IAM complexity, and local development friction for the 4-5 student team.
2. **Architecture Pattern**: **Event Bus Abstraction Pattern (`IEventBus`)**.
   - The application layer interacts strictly with the `IEventBus` interface.
   - The default and active runtime implementation is `InMemoryEventBusAdapter` powered by `@nestjs/event-emitter`.
   - The design guarantees pluggability: an `AwsEventBridgeBusAdapter` can be plugged in the future without modifying business logic.
3. **No Event Sourcing**: State remains persisted in PostgreSQL relational tables. Events are used strictly for decoupled asynchronous side effects.

---

## 2. Architecture & Directory Structure

```text
src/
├── core/
│   ├── events/
│   │   ├── domain-event.base.ts                 # Abstract base class for all domain events
│   │   ├── constants/
│   │   │   └── events.constants.ts              # Injection token: EVENT_BUS_TOKEN
│   │   ├── interfaces/
│   │   │   └── event-bus.interface.ts           # IEventBus interface definition
│   │   ├── adapters/
│   │   │   └── in-memory-event-bus.adapter.ts   # Implementation using EventEmitter2
│   │   └── events.module.ts                     # Global core module exporting IEventBus
│   ├── config/
│   ├── database/
│   └── graphql/
├── modules/
│   ├── users/
│   ├── auth/
│   ├── trips/                                   # Future modules will follow:
│   │   ├── events/                              # Concrete events (e.g. trip-published.event.ts)
│   │   └── listeners/                           # Event handlers (e.g. trip-matching.listener.ts)
│   └── bookings/
│       ├── events/                              # e.g. booking-approved.event.ts
│       └── listeners/                           # e.g. booking-notification.listener.ts
└── app.module.ts                                # Imports EventsModule
```

---

## 3. Detailed Component Design

### 3.1 Base Domain Event (`DomainEvent`)
Every business event in the system must extend `DomainEvent`:

```typescript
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

### 3.2 Event Bus Interface (`IEventBus`)
Clean boundary between application services and message dispatching:

```typescript
export interface IEventBus {
  publish<T extends DomainEvent>(event: T): Promise<void>;
  publishAll(events: DomainEvent[]): Promise<void>;
}
```

### 3.3 In-Memory Adapter (`InMemoryEventBusAdapter`)
Uses NestJS `@nestjs/event-emitter` under the hood:

```typescript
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

### 3.4 Module Registration (`EventsModule`)
Provides `EVENT_BUS_TOKEN` globally:

```typescript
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

---

## 4. Module Usage Conventions

### Publishing an Event:
Inside any Domain Service:
```typescript
@Injectable()
export class BookingService {
  constructor(
    @Inject(EVENT_BUS_TOKEN) private readonly eventBus: IEventBus,
  ) {}

  async approveBooking(bookingId: string): Promise<Booking> {
    // 1. Mutate state within DB transaction
    // 2. Publish Domain Event
    await this.eventBus.publish(new BookingApprovedEvent(bookingId, passengerId, tripId));
  }
}
```

### Handling an Event:
Inside a Listener in the target module:
```typescript
@Injectable()
export class BookingNotificationListener {
  constructor(private readonly notificationService: NotificationService) {}

  @OnEvent(BookingApprovedEvent.EVENT_NAME, { async: true })
  async handleBookingApproved(event: BookingApprovedEvent): Promise<void> {
    await this.notificationService.notifyPassenger(event.passengerId, 'Booking approved!');
  }
}
```

---

## 5. Verification & Testing Plan

1. **Unit Tests**:
   - `domain-event.base.spec.ts`: Verify `eventId` is a valid UUID, `occurredAt` is set, and properties pass through.
   - `in-memory-event-bus.adapter.spec.ts`: Verify that `publish()` and `publishAll()` invoke `eventEmitter.emitAsync()` with correct event name and payload.
2. **Integration Test**:
   - `events.integration.spec.ts`: Test end-to-end publishing of a sample domain event and assertion of listener receipt.
3. **Build & Existing Tests**:
   - Verify `npm run build` succeeds without compilation errors.
   - Verify `npm test` continues to pass 100%.
