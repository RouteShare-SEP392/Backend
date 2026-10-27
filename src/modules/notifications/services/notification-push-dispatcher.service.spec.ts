jest.mock("@nestjs/bullmq", () => ({ InjectQueue: () => () => {} }));
import { NotificationPushDispatcher } from "./notification-push-dispatcher.service";
describe("outbox dispatcher", () => {
  it("enqueues immediately without waiting for the recovery timer and catches Redis failure", async () => {
    const queue = { enqueue: jest.fn().mockRejectedValue(new Error("redis")) };
    const db = {
      query: jest
        .fn()
        .mockResolvedValue([{ notification_id: "n", generation: 0 }]),
    };
    const service = new NotificationPushDispatcher(db as never, queue as never);
    await expect(
      service.enqueueCreated([{ id: "n" }] as never),
    ).resolves.toBeUndefined();
    expect(queue.enqueue).toHaveBeenCalledWith("n", 0);
  });
  it("scans every 30 seconds and stops on shutdown", async () => {
    jest.useFakeTimers();
    const service = new NotificationPushDispatcher(
      { query: jest.fn().mockResolvedValue([]) } as never,
      {} as never,
    );
    const scan = jest.spyOn(service, "dispatchDue").mockResolvedValue();
    service.onModuleInit();
    await Promise.resolve();
    expect(scan).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(30000);
    await Promise.resolve();
    expect(scan).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
    jest.advanceTimersByTime(30000);
    expect(scan).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });
});
