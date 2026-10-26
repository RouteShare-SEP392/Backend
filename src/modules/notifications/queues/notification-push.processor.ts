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
  constructor(private readonly outbox: NotificationPushOutboxService) {
    super();
  }
  async process(job: Job<{ outboxId: string }>, token?: string): Promise<void> {
    try {
      await this.outbox.deliver(job.data.outboxId);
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
