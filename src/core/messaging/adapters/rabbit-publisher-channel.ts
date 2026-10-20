import { Injectable } from '@nestjs/common';
import { ConfirmChannel } from 'amqplib';

@Injectable()
export class RabbitPublisherChannel {
  private channel?: ConfirmChannel;

  bind(channel: ConfirmChannel): this {
    this.channel = channel;
    return this;
  }

  unbind(channel: ConfirmChannel): void {
    if (this.channel === channel) this.channel = undefined;
  }

  current(): ConfirmChannel {
    if (!this.channel) throw new Error('Kênh gửi message chưa sẵn sàng.');
    return this.channel;
  }
}
