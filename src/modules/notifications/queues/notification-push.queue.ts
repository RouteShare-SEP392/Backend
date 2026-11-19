import { Injectable } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
export const NOTIFICATION_PUSH_QUEUE = "notification-push";
@Injectable()
export class NotificationPushQueue {
  constructor(
    @InjectQueue(NOTIFICATION_PUSH_QUEUE) private readonly queue: Queue,
  ) {}
  async enqueue(id: string, generation: number, kind: 'INBOX' | 'CHAT' = 'INBOX'): Promise<void> {
    const jobId = `${kind === 'CHAT' ? 'chat-' : ''}${id}-${generation}`;
    const old = await this.queue.getJob(jobId);
    if (old) {
      const state = await old.getState();
      if (state === "failed" || state === "completed") await old.remove();
      else return;
    }
    await this.queue.add(
      "deliver",
      { outboxId: id, kind },
      {
        jobId,
        attempts: 5,
        backoff: { type: "exponential", delay: 2000, jitter: 0.25 },
        removeOnComplete: { age: 86400, count: 1000 },
        removeOnFail: { age: 7 * 86400, count: 10000 },
      },
    );
  }
  async enqueueChat(id: string): Promise<void> {
    await this.enqueue(id, 0, 'CHAT');
  }
}
