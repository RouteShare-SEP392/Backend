jest.mock("@nestjs/bullmq", () => ({
  InjectQueue: () => () => {},
  Processor: () => () => {},
  WorkerHost: class {},
}));
import { DataSource } from "typeorm";
import { randomUUID } from "crypto";
import { Queue, Worker } from "bullmq";
import { NotificationPushProcessor } from "../queues/notification-push.processor";
import { AddNotificationPushOutbox1793155200000 as Migration } from "../../../core/database/migrations/1793155200000-AddNotificationPushOutbox";
import { NotificationDeliveryService } from "./notification-delivery.service";
import { NotificationPushOutboxService } from "./notification-push-outbox.service";
import { NotificationPushDispatcher } from "./notification-push-dispatcher.service";
import { NotificationPushQueue } from "../queues/notification-push.queue";
import { PushRetryError, PushFailedError } from "./notification-push-policy";
const enabled = !!process.env.OUTBOX_LOCAL_PG_PORT;
(enabled ? describe : describe.skip)("outbox isolated PostgreSQL/Redis", () => {
  let db: DataSource, queue: Queue;
  const schema = "outbox_check_" + randomUUID().replace(/-/g, "");
  const passenger = randomUUID(),
    driver = randomUUID(),
    trip = randomUUID(),
    booking = randomUUID();
  const push = { sendToTokens: jest.fn() };
  let worker: NotificationPushOutboxService,
    delivery: NotificationDeliveryService;
  beforeAll(async () => {
    db = new DataSource({
      type: "postgres",
      host: "127.0.0.1",
      port: Number(process.env.OUTBOX_LOCAL_PG_PORT),
      username: "postgres",
      password: "outbox-local-test",
      database: "outbox_check",
      synchronize: false,
      extra: { options: `-c search_path=${schema},public` },
    });
    await db.initialize();
    await db.query(`CREATE SCHEMA ${schema}`);
    await db.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto;
     CREATE TABLE users(id uuid PRIMARY KEY,role text NOT NULL DEFAULT 'USER');
     CREATE TABLE trips(id uuid PRIMARY KEY,status text NOT NULL);
     CREATE TABLE bookings(id uuid PRIMARY KEY,trip_id uuid,status text,cancellation_reason_code text,arrived_at timestamptz);
     CREATE TABLE booking_stop_events(booking_id uuid,event_type text);
     CREATE TABLE user_push_tokens(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,token text,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
     CREATE TABLE notifications(id uuid PRIMARY KEY,event_id uuid,recipient_id uuid,notification_type text,booking_id uuid,trip_id uuid,
       aggregate_version integer,title text,body text,created_at timestamptz DEFAULT now(),UNIQUE(event_id,recipient_id,notification_type));`);
    const r = db.createQueryRunner();
    await new Migration().up(r);
    await new Migration().down(r);
    await new Migration().up(r);
    await r.release();
    queue = new Queue("outbox-local-check", {
      connection: {
        host: "127.0.0.1",
        port: Number(process.env.OUTBOX_LOCAL_REDIS_PORT),
        maxRetriesPerRequest: 1,
      },
    });
  }, 30000);
  beforeEach(async () => {
    jest.clearAllMocks();
    push.sendToTokens.mockReset();
    await db.query(
      "TRUNCATE notification_push_replays,notification_push_devices,notification_push_outbox,notifications,user_push_tokens,booking_stop_events,bookings,trips,users CASCADE",
    );
    await queue.obliterate({ force: true });
    await db.query(`INSERT INTO users(id) VALUES($1),($2)`, [
      passenger,
      driver,
    ]);
    await db.query(`INSERT INTO trips VALUES($1,'IN_PROGRESS')`, [trip]);
    await db.query(
      `INSERT INTO bookings(id,trip_id,status) VALUES($1,$2,'CONFIRMED')`,
      [booking, trip],
    );
    delivery = new NotificationDeliveryService({
      enqueueCreated: jest.fn(),
    } as never);
    worker = new NotificationPushOutboxService(db, push as never);
  });
  afterAll(async () => {
    await queue?.close();
    if (db?.isInitialized) {
      await db.query(`DROP SCHEMA ${schema} CASCADE`);
      await db.destroy();
    }
  });
  async function notice(type = "booking.alighted") {
    const rows = await db.transaction((m) =>
      delivery.persist(m, {
        eventId: randomUUID(),
        type,
        bookingId: booking,
        aggregateVersion: 1,
        messages: [
          {
            recipientId: passenger,
            title: "Đã trả khách",
            body: "A → B · 22:47 · 1 chỗ",
          },
        ],
      }),
    );
    return rows[0].id;
  }
  async function token(value: string, user = passenger) {
    const [r] = await db.query(
      "INSERT INTO user_push_tokens(user_id,token,created_at) VALUES($1,$2,now()-interval '1 minute') RETURNING id",
      [user, value],
    );
    return r.id;
  }
  async function state(id: string) {
    return (
      await db.query(
        "SELECT * FROM notification_push_outbox WHERE notification_id=$1",
        [id],
      )
    )[0];
  }
  async function due(id: string) {
    await db.query(
      "UPDATE notification_push_outbox SET available_at=now(),dispatch_until=NULL WHERE notification_id=$1",
      [id],
    );
  }
  it("rolls back state, both inbox rows and intents together", async () => {
    await expect(
      db.transaction(async (m) => {
        await m.query(`UPDATE trips SET status='COMPLETED' WHERE id=$1`, [
          trip,
        ]);
        await delivery.persist(m, {
          eventId: randomUUID(),
          type: "trip.completed",
          tripId: trip,
          aggregateVersion: 1,
          messages: [passenger, driver].map((recipientId) => ({
            recipientId,
            title: "x",
            body: "x",
          })),
        });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect((await db.query("SELECT status FROM trips"))[0].status).toBe(
      "IN_PROGRESS",
    );
    expect(await db.query("SELECT * FROM notifications")).toHaveLength(0);
    expect(
      await db.query("SELECT * FROM notification_push_outbox"),
    ).toHaveLength(0);
  });
  it("deduplicates each stakeholder inbox and intent", async () => {
    const batch = {
      eventId: randomUUID(),
      type: "trip.started",
      tripId: trip,
      aggregateVersion: 1,
      messages: [passenger, driver].map((recipientId) => ({
        recipientId,
        title: "x",
        body: "x",
      })),
    };
    await db.transaction((m) => delivery.persist(m, batch));
    await db.transaction((m) => delivery.persist(m, batch));
    expect(await db.query("SELECT * FROM notifications")).toHaveLength(2);
    expect(
      await db.query("SELECT * FROM notification_push_outbox"),
    ).toHaveLength(2);
  });
  it("retries only the failed device after partial success", async () => {
    await token("a");
    await token("b");
    const id = await notice();
    push.sendToTokens.mockImplementation(async ([t]) => [
      { token: t, status: t === "a" ? "success" : "transient" },
    ]);
    await expect(worker.deliver(id)).rejects.toBeInstanceOf(PushRetryError);
    expect((await state(id)).state).toBe("PENDING");
    await due(id);
    push.sendToTokens
      .mockClear()
      .mockImplementation(async ([t]) => [{ token: t, status: "success" }]);
    await worker.deliver(id);
    expect(push.sendToTokens).toHaveBeenCalledTimes(1);
    expect(push.sendToTokens.mock.calls[0][0]).toEqual(["b"]);
    expect((await state(id)).state).toBe("ACCEPTED");
  });
  it("keeps five attempts durable across worker recreation and never auto-replays failed work", async () => {
    await token("a");
    const id = await notice();
    push.sendToTokens.mockResolvedValue([{ token: "a", status: "transient" }]);
    for (let i = 1; i <= 5; i++) {
      await due(id);
      await expect(
        new NotificationPushOutboxService(db, push as never).deliver(id),
      ).rejects.toBeInstanceOf(i === 5 ? PushFailedError : PushRetryError);
    }
    await worker.deliver(id);
    expect(push.sendToTokens).toHaveBeenCalledTimes(5);
    expect((await state(id)).state).toBe("FAILED");
    const enqueue = jest.fn();
    await new NotificationPushDispatcher(db, {
      enqueue,
    } as never).dispatchDue();
    expect(enqueue).not.toHaveBeenCalled();
  });
  it("skips reassigned tokens and never sends historical backlog to a new device", async () => {
    const tid = await token("a");
    const id = await notice();
    push.sendToTokens.mockResolvedValue([{ token: "a", status: "transient" }]);
    await expect(worker.deliver(id)).rejects.toBeInstanceOf(PushRetryError);
    await db.query("UPDATE user_push_tokens SET user_id=$2 WHERE id=$1", [
      tid,
      driver,
    ]);
    await token("new-device");
    await due(id);
    push.sendToTokens.mockClear();
    await worker.deliver(id);
    expect(push.sendToTokens).not.toHaveBeenCalled();
    expect((await state(id)).state).toBe("SKIPPED");
  });
  it("skips expired and superseded requests without removing inbox", async () => {
    await token("a");
    const stale = await notice("booking.requested");
    await worker.deliver(stale);
    expect((await state(stale)).state).toBe("SKIPPED");
    const expired = await notice();
    await db.query(
      `UPDATE notification_push_outbox SET expires_at=now()-interval '1 second' WHERE notification_id=$1`,
      [expired],
    );
    await worker.deliver(expired);
    expect((await state(expired)).state).toBe("EXPIRED");
    expect(push.sendToTokens).not.toHaveBeenCalled();
    expect(await db.query("SELECT * FROM notifications")).toHaveLength(2);
  });
  it("recovers missed enqueue and erased/retained queue jobs without resetting DB attempts", async () => {
    const id = await notice();
    const q = new NotificationPushQueue(queue);
    const scanner = new NotificationPushDispatcher(db, q);
    await scanner.dispatchDue();
    expect(await queue.getJob(`${id}-0`)).toBeTruthy();
    await queue.obliterate({ force: true });
    await due(id);
    await scanner.dispatchDue();
    expect(await queue.getJob(`${id}-0`)).toBeTruthy();
    const queued = await queue.getJob(`${id}-0`);
    await queued!.remove();
    await queue.add(
      "deliver",
      { outboxId: id },
      { jobId: `${id}-0`, attempts: 1, removeOnFail: false },
    );
    const w = new Worker(
      queue.name,
      async () => {
        throw new Error("crash before claiming DB");
      },
      {
        connection: {
          host: "127.0.0.1",
          port: Number(process.env.OUTBOX_LOCAL_REDIS_PORT),
          maxRetriesPerRequest: null,
        },
      },
    );
    let timer: NodeJS.Timeout | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        w.once("failed", () => resolve());
        timer = setTimeout(() => reject(new Error("failure timeout")), 5000);
      });
    } finally {
      if (timer) clearTimeout(timer);
      await w.close();
    }
    // Simulate an infrastructure-exhausted retained job while the durable intent still has budget.
    const retained = await queue.getJob(`${id}-0`);
    expect(await retained!.getState()).toBe("failed");
    await due(id);
    await scanner.dispatchDue();
    expect(await queue.getJob(`${id}-0`)).toBeTruthy();
    expect((await state(id)).state).toBe("PENDING");
  });
  it("fences a stale sender after lease recovery", async () => {
    await token("a");
    const id = await notice();
    push.sendToTokens.mockImplementation(async () => {
      await db.query(
        `UPDATE notification_push_outbox SET lease_until=now()-interval '1 second' WHERE notification_id=$1`,
        [id],
      );
      await new NotificationPushDispatcher(db, {
        enqueue: jest.fn(),
      } as never).dispatchDue();
      return [{ token: "a", status: "success" }];
    });
    await worker.deliver(id);
    expect((await state(id)).state).toBe("PENDING");
    expect(
      (await db.query("SELECT state FROM notification_push_devices"))[0].state,
    ).toBe("PENDING");
  });
  it("uses real BullMQ delayed retry and sends immediately on the normal path", async () => {
    await token("a");
    const id = await notice();
    push.sendToTokens
      .mockResolvedValueOnce([{ token: "a", status: "transient" }])
      .mockResolvedValue([{ token: "a", status: "success" }]);
    const processor = new NotificationPushProcessor(worker, {} as never);
    const w = new Worker(
      queue.name,
      (job, lock) => processor.process(job, lock),
      {
        connection: {
          host: "127.0.0.1",
          port: Number(process.env.OUTBOX_LOCAL_REDIS_PORT),
          maxRetriesPerRequest: null,
        },
      },
    );
    let timer: NodeJS.Timeout | undefined;
    try {
      const completed = new Promise<void>((resolve, reject) => {
        w.on("completed", () => resolve());
        w.on("failed", (_job, e) => reject(e));
        timer = setTimeout(() => reject(new Error("worker timeout")), 12000);
      });
      await new NotificationPushDispatcher(
        db,
        new NotificationPushQueue(queue),
      ).enqueueCreated([{ id }] as never);
      await completed;
      expect(push.sendToTokens).toHaveBeenCalledTimes(2);
      expect((await state(id)).state).toBe("ACCEPTED");
    } finally {
      if (timer) clearTimeout(timer);
      await w.close();
    }
  }, 15000);
  it("allows only one concurrent sender to own an intent", async () => {
    await token("a");
    const id = await notice();
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>((r) => (enter = r)),
      held = new Promise<void>((r) => (release = r));
    push.sendToTokens.mockImplementation(async () => {
      enter();
      await held;
      return [{ token: "a", status: "success" }];
    });
    const first = worker.deliver(id);
    await entered;
    await new NotificationPushOutboxService(db, push as never).deliver(id);
    release();
    await first;
    expect(push.sendToTokens).toHaveBeenCalledTimes(1);
  });
  it("uses bounded indexed due scans with 10000 terminal intents", async () => {
    await notice();
    await db.query(
      `WITH old AS (INSERT INTO notifications(id,event_id,recipient_id,notification_type,booking_id,aggregate_version,title,body)
     SELECT gen_random_uuid(),gen_random_uuid(),$1,'booking.alighted',$2,1,'x','x' FROM generate_series(1,10000) RETURNING id)
     INSERT INTO notification_push_outbox(notification_id,state) SELECT id,'ACCEPTED' FROM old`,
      [passenger, booking],
    );
    await db.query("ANALYZE notification_push_outbox");
    const result =
      await db.query(`EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) SELECT notification_id FROM notification_push_outbox
     WHERE (state='PENDING' AND available_at<=now() AND (dispatch_until IS NULL OR dispatch_until<=now()))
       OR (state='LEASED' AND lease_until<=now()) ORDER BY available_at LIMIT 100 FOR UPDATE SKIP LOCKED`);
    const plan = result[0]["QUERY PLAN"][0];
    expect(JSON.stringify(plan)).toMatch(
      /notification_push_due|notification_push_abandoned/,
    );
    expect(plan.Plan["Actual Rows"]).toBeLessThanOrEqual(100);
    console.info("Local outbox scan execution ms:", plan["Execution Time"]);
  });
  it("audits admin replay without resetting successful devices", async () => {
    await token("a");
    await token("b");
    const id = await notice();
    push.sendToTokens.mockImplementation(async ([t]) => [
      { token: t, status: t === "a" ? "success" : "permanent" },
    ]);
    await expect(worker.deliver(id)).rejects.toBeInstanceOf(PushFailedError);
    await db.query(`UPDATE users SET role='ADMIN' WHERE id=$1`, [driver]);
    await worker.replayFailed(id, driver, "Sửa cấu hình Firebase");
    expect((await state(id)).generation).toBe(1);
    expect(
      await db.query("SELECT * FROM notification_push_replays"),
    ).toHaveLength(1);
    const states = await db.query(
      "SELECT state,attempts FROM notification_push_devices ORDER BY state",
    );
    expect(states).toEqual([
      { state: "ACCEPTED", attempts: 1 },
      { state: "PENDING", attempts: 0 },
    ]);
  });
});
