import { EventEmitter } from 'events';
import { Test } from '@nestjs/testing';
import { MessagingPublisherModule } from '../messaging-publisher.module';
import { MESSAGE_PUBLISHER } from '../constants/messaging.tokens';
import { MessagePublisher } from '../interfaces/message-publisher.interface';
import { RabbitPublisherChannel } from './rabbit-publisher-channel';
import { RabbitMqPublisherAdapter } from './rabbitmq-publisher.adapter';

describe('RabbitMQ publisher adapter through DI', () => {
  it('keeps in-flight confirms on their original channel across reconnection', async () => {
    const channels = new RabbitPublisherChannel();
    const publisher = new RabbitMqPublisherAdapter(channels);
    const oldChannel = new EventEmitter() as any;
    const newChannel = new EventEmitter() as any;
    let confirmOld: (error?: Error) => void;
    oldChannel.publish = (_exchange, _key, _body, _props, confirm) => { confirmOld = confirm; return true; };
    newChannel.publish = (_exchange, _key, _body, _props, confirm) => { confirm(null); return true; };
    channels.bind(oldChannel);
    const pending = publisher.publishBytes('', 'queue', Buffer.from('{}'), 'old-event');
    channels.bind(newChannel);
    channels.unbind(oldChannel);
    await publisher.publishBytes('', 'queue', Buffer.from('{}'), 'new-event');
    expect(oldChannel.listenerCount('close')).toBe(1);
    confirmOld(null);
    await pending;
    expect(oldChannel.listenerCount('close')).toBe(0);
    expect(oldChannel.listenerCount('return')).toBe(0);
    expect(newChannel.listenerCount('close')).toBe(0);
  });
  it('resolves the transport interface and rejects publish before a channel is bound', async () => {
    const app = await Test.createTestingModule({ imports: [MessagingPublisherModule] }).compile();
    try {
      const publisher = app.get<MessagePublisher>(MESSAGE_PUBLISHER);
      await expect(publisher.publishBytes('', 'queue', Buffer.from('{}'), 'event')).rejects.toThrow();
      const channel = new EventEmitter() as any;
      let options: any;
      channel.publish = (_exchange, _key, _body, props, confirm) => {
        options = props;
        confirm(null);
        return true;
      };
      app.get(RabbitPublisherChannel).bind(channel);
      await publisher.publishBytes('', 'queue', Buffer.from('{}'), 'stable-event', { retryAttempt: 1 });
      expect(options).toMatchObject({ persistent: true, mandatory: true, messageId: 'stable-event', headers: { retryAttempt: 1 } });
      channel.publish = (_exchange, _key, _body, props, confirm) => {
        channel.emit('return', { properties: { correlationId: props.correlationId } });
        confirm(null);
      };
      await expect(publisher.publishBytes('', 'missing', Buffer.from('{}'), 'stable-event')).rejects.toThrow();
      app.get(RabbitPublisherChannel).unbind(channel);
      await expect(publisher.publishBytes('', 'queue', Buffer.from('{}'), 'stable-event')).rejects.toThrow();
    } finally { await app.close(); }
  });
});
