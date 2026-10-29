import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { DataSource } from "typeorm";
import type { NotificationPushQueue } from "../queues/notification-push.queue";
import type { CreatedNotification } from "./notification-delivery.service";
import { PUSH_SCAN_MS } from "./notification-push-policy";
@Injectable()
export class NotificationPushDispatcher
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(NotificationPushDispatcher.name);
  private timer?: NodeJS.Timeout;
  private scanning = false;
  constructor(
    private readonly db: DataSource,
    @Inject("NotificationPushQueue")
    private readonly queue: NotificationPushQueue,
  ) {}
  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.dispatchDue();
    }, PUSH_SCAN_MS);
    this.timer.unref();
    void this.dispatchDue();
  }
  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
  async enqueueCreated(created: CreatedNotification[]): Promise<void> {
    if (!created.length) return;
    try {
      const rows = await this.db.query(
        `SELECT notification_id,generation FROM notification_push_outbox
       WHERE notification_id=ANY($1::uuid[]) AND state='PENDING'`,
        [created.map((n) => n.id)],
      );
      await this.enqueueRows(rows);
    } catch {
      this.logger.warn("Chưa xếp được push; outbox sẽ phục hồi.");
    }
  }
  async dispatchDue(limit = 100): Promise<void> {
    if (this.scanning) return;
    this.scanning = true;
    try {
      // Claim discovery briefly. Worker claims are separate and fenced; network never holds a DB lock.
      const rows = await this.db.query(
        `WITH due AS (
       SELECT notification_id FROM notification_push_outbox
       WHERE (state='PENDING' AND available_at<=now() AND (dispatch_until IS NULL OR dispatch_until<=now())) OR (state='LEASED' AND lease_until<=now())
       ORDER BY available_at LIMIT $1 FOR UPDATE SKIP LOCKED
     ), dispatched AS (UPDATE notification_push_outbox o SET state='PENDING',fence=NULL,lease_until=NULL,
       dispatch_until=now()+interval '30 seconds',updated_at=now()
       FROM due WHERE o.notification_id=due.notification_id RETURNING o.notification_id,o.generation) SELECT * FROM dispatched`,
        [limit],
      );
      await this.enqueueRows(rows);
    } catch {
      this.logger.warn("Chưa quét được outbox thông báo; sẽ thử lại.");
    } finally {
      this.scanning = false;
    }
  }
  private async enqueueRows(
    rows: Array<{ notification_id: string; generation: number }>,
  ): Promise<void> {
    await Promise.all(
      rows.map(async (row) => {
        let timer: NodeJS.Timeout | undefined;
        try {
          await Promise.race([
            this.queue.enqueue(row.notification_id, row.generation),
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new Error("Redis timeout")),
                3000,
              );
            }),
          ]);
        } catch {
          this.logger.warn(`Chờ phục hồi push ${row.notification_id}.`);
        } finally {
          if (timer) clearTimeout(timer);
        }
      }),
    );
  }
}
