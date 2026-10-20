import { Module } from '@nestjs/common';
import { MESSAGE_PUBLISHER } from './constants/messaging.tokens';
import { RabbitMqPublisherAdapter } from './adapters/rabbitmq-publisher.adapter';
import { RabbitPublisherChannel } from './adapters/rabbit-publisher-channel';

@Module({
  providers: [RabbitPublisherChannel, { provide: MESSAGE_PUBLISHER, useClass: RabbitMqPublisherAdapter }],
  exports: [MESSAGE_PUBLISHER, RabbitPublisherChannel],
})
export class MessagingPublisherModule {}
