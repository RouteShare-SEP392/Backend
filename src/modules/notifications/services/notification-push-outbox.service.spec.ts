import { NotificationPushOutboxService } from "./notification-push-outbox.service";
describe("outbox delivery", () => {
  it("does not send or mutate when another worker owns the intent", async () => {
    const db = {
      transaction: async (fn) => fn({ query: jest.fn().mockResolvedValue([]) }),
    };
    const push = { sendToTokens: jest.fn() };
    const service = new NotificationPushOutboxService(
      db as never,
      push as never,
    );
    await service.deliver("id");
    expect(push.sendToTokens).not.toHaveBeenCalled();
  });
  it("rejects non-admin replay before changing delivery state", async () => {
    const query = jest.fn().mockResolvedValue([]);
    const service = new NotificationPushOutboxService(
      { transaction: async (fn) => fn({ query }) } as never,
      {} as never,
    );
    await expect(service.replayFailed("n", "user", "retry")).rejects.toThrow();
    expect(query).toHaveBeenCalledTimes(1);
  });
});
