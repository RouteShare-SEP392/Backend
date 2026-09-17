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
