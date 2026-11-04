import "reflect-metadata";
import * as dotenv from "dotenv";
import { join } from "path";
import { DataSource } from "typeorm";
import { Queue } from "bullmq";
import { TripNoShowService } from "../src/modules/trips/services/lifecycle/trip-no-show.service";
import { DriverViolationService } from "../src/modules/drivers/services/driver-violation.service";
import { NotificationDeliveryService } from "../src/modules/notifications/services/notification-delivery.service";
import { NotificationPushDispatcher } from "../src/modules/notifications/services/notification-push-dispatcher.service";
import {
  NotificationPushQueue,
  NOTIFICATION_PUSH_QUEUE,
} from "../src/modules/notifications/queues/notification-push.queue";
import { TRIP_LIFECYCLE_QUEUE } from "../src/modules/trips/queues/trip-lifecycle.constants";

dotenv.config({ quiet: true });
const tripId = process.argv[2];
const apply = process.argv.includes("--apply");
if (
  !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    tripId ?? "",
  )
)
  throw new Error(
    "Cần mã chuyến UUID hợp lệ. Mặc định chỉ kiểm tra; thêm --apply để xử lý.",
  );

async function run() {
  const db = new DataSource({
    type: "postgres",
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : false,
    entities: [join(__dirname, "../src/**/*.entity.ts")],
    synchronize: false,
    logging: false,
    extra: { connectionTimeoutMillis: 10000, statement_timeout: 15000 },
  });
  let queue: Queue | undefined;
  let pushQueue: Queue | undefined;
  try {
    await db.initialize();
    const [before] = await db.query(
      `SELECT status,departure_time <= now()-interval '15 minutes' AS overdue
      FROM trips WHERE id=$1`,
      [tripId],
    );
    if (!before) throw new Error("Không tìm thấy chuyến đi.");
    console.log("before", JSON.stringify(before));
    if (!apply) return;
    pushQueue = new Queue(NOTIFICATION_PUSH_QUEUE, {
      connection: {
        host: process.env.REDIS_HOST || "localhost",
        port: Number(process.env.REDIS_PORT || 6379),
        password: process.env.REDIS_PASSWORD || undefined,
        maxRetriesPerRequest: 1,
        connectTimeout: 3000,
        retryStrategy: () => null,
      },
    });
    const dispatcher = new NotificationPushDispatcher(
      db,
      new NotificationPushQueue(pushQueue),
    );
    const service = new TripNoShowService(
      db,
      new NotificationDeliveryService(dispatcher),
      new DriverViolationService(db),
    );
    await service.check(tripId);
    console.log(
      "after",
      JSON.stringify(
        (
          await db.query(
            "SELECT status,cancellation_reason FROM trips WHERE id=$1",
            [tripId],
          )
        )[0],
      ),
    );
    queue = new Queue(TRIP_LIFECYCLE_QUEUE, {
      connection: {
        host: process.env.REDIS_HOST || "localhost",
        port: Number(process.env.REDIS_PORT || 6379),
        password: process.env.REDIS_PASSWORD || undefined,
        maxRetriesPerRequest: 1,
        connectTimeout: 5000,
        retryStrategy: () => null,
      },
    });
    const job = await queue.getJob(`no-show-${tripId}`);
    // State is already committed by the new service. An old worker safely skips this terminal trip.
    if (job && (await job.getState()) === "failed") {
      await job.retry();
      console.log("failedJobRequeued", true);
    }
  } finally {
    if (queue) await queue.close();
    if (pushQueue) await pushQueue.close();
    if (db.isInitialized) await db.destroy();
  }
}
run().catch((error) => {
  console.error("replayFailure", error.code || error.name);
  process.exitCode = 1;
});
