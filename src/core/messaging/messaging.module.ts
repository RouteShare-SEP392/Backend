import { Module } from '@nestjs/common';
import { OutboxWriter } from './services/outbox-writer.service';
@Module({ providers: [OutboxWriter], exports: [OutboxWriter] })
export class MessagingModule {
}
