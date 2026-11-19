import { ChatPushDeliveryService } from '../services/chat-push-delivery.service';
import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Job, DelayedError, UnrecoverableError } from "bullmq";
import {
  PushRetryError,
  PushFailedError,
} from "../services/notification-push-policy";
import { NOTIFICATION_PUSH_QUEUE } from "./notification-push.queue";
import { NotificationPushOutboxService } from "../services/notification-push-outbox.service";
@Processor(NOTIFICATION_PUSH_QUEUE, { concurrency: 5 })
export class NotificationPushProcessor extends WorkerHost {
  constructor(private readonly outbox: NotificationPushOutboxService, private readonly chat: ChatPushDeliveryService) {
    super();
  }
  async process(job: Job<{ outboxId: string; kind?: 'INBOX' | 'CHAT' }>, token?: string): Promise<void> {
    try {
      if (job.data.kind === 'CHAT') {
        const delay = await this.chat.deliver(job.data.outboxId);
        if (typeof delay === 'number') throw new PushRetryError(delay);
      }
      else await this.outbox.deliver(job.data.outboxId);
    } catch (error) {
      if (error instanceof PushRetryError) {
        await job.moveToDelayed(Date.now() + error.delayMs, token);
        throw new DelayedError();
      }
      if (error instanceof PushFailedError)
        throw new UnrecoverableError(error.message);
      throw error;
    }
  }
}
