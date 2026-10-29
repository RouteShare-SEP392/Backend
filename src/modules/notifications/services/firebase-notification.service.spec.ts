import { Test, TestingModule } from "@nestjs/testing";
import { getRepositoryToken } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { FirebaseNotificationService } from "./firebase-notification.service";
import { UserPushToken } from "../entities/user-push-token.entity";
import * as messaging from "firebase-admin/messaging";

jest.mock("firebase-admin/app", () => ({
  getApps: jest.fn(() => [{ name: "[DEFAULT]" }]),
  initializeApp: jest.fn(),
  cert: jest.fn(),
}));

jest.mock("firebase-admin/messaging", () => {
  const sendEachForMulticastMock = jest.fn();
  return {
    getMessaging: jest.fn(() => ({
      sendEachForMulticast: sendEachForMulticastMock,
    })),
  };
});

describe("FirebaseNotificationService", () => {
  let service: FirebaseNotificationService;
  let pushTokenRepo: jest.Mocked<Repository<UserPushToken>>;

  beforeEach(async () => {
    pushTokenRepo = {
      findOne: jest.fn(),
      upsert: jest.fn().mockResolvedValue({}),
      find: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
      delete: jest.fn(),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FirebaseNotificationService,
        {
          provide: getRepositoryToken(UserPushToken),
          useValue: pushTokenRepo,
        },
      ],
    }).compile();

    service = module.get<FirebaseNotificationService>(
      FirebaseNotificationService,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("registerToken", () => {
    it("atomically assigns a device token to the authenticated account", async () => {
      expect(
        await service.registerToken("user-new", "token-shared", "ios"),
      ).toBe(true);
      expect(pushTokenRepo.upsert).toHaveBeenCalledWith(
        { userId: "user-new", token: "token-shared", deviceType: "ios" },
        ["token"],
      );
    });
  });

  describe("per-device results", () => {
    it("returns each provider outcome without losing successful devices", async () => {
      const send = messaging.getMessaging().sendEachForMulticast as jest.Mock;
      send.mockResolvedValueOnce({
        responses: [
          { success: true },
          {
            success: false,
            error: { code: "messaging/registration-token-not-registered" },
          },
          { success: false, error: { code: "messaging/server-unavailable" } },
        ],
      });
      expect(
        await service.sendToTokens(["ok", "invalid", "retry"], {
          title: "test",
          body: "test",
        }),
      ).toEqual([
        { token: "ok", status: "success" },
        { token: "invalid", status: "invalid" },
        { token: "retry", status: "transient" },
      ]);
    });
    it("backs off rate limits and makes credential faults operator-visible", async () => {
      const send = messaging.getMessaging().sendEachForMulticast as jest.Mock;
      send.mockResolvedValueOnce({
        responses: [
          { success: false, error: { code: "messaging/quota-exceeded" } },
          {
            success: false,
            error: { code: "messaging/mismatched-credential" },
          },
        ],
      });
      const results = await service.sendToTokens(["rate", "auth"], {
        title: "x",
        body: "x",
      });
      expect(results[0]).toMatchObject({
        status: "transient",
        retryAfterMs: 60000,
      });
      expect(results[1]).toMatchObject({
        status: "permanent",
        code: "messaging/mismatched-credential",
      });
    });
    it("splits 501 devices without exceeding the provider limit", async () => {
      const send = messaging.getMessaging().sendEachForMulticast as jest.Mock;
      send.mockImplementation(async ({ tokens }) => ({
        responses: tokens.map(() => ({ success: true })),
      }));
      const results = await service.sendToTokens(
        Array.from({ length: 501 }, (_, i) => `token-${i}`),
        { title: "test", body: "test" },
      );
      expect(results).toHaveLength(501);
      expect(send.mock.calls.map(([request]) => request.tokens.length)).toEqual(
        [500, 1],
      );
    });
  });

  describe("unregisterToken", () => {
    it("should delete token from database", async () => {
      pushTokenRepo.delete.mockResolvedValue({ affected: 1 } as any);

      const result = await service.unregisterToken("user-1", "token-to-delete");

      expect(result).toBe(true);
      expect(pushTokenRepo.delete).toHaveBeenCalledWith({
        userId: "user-1",
        token: "token-to-delete",
      });
    });
  });

  it("a stale logout cannot delete a token now owned by another account", async () => {
    pushTokenRepo.delete.mockResolvedValue({ affected: 0 } as any);
    expect(await service.unregisterToken("old-user", "shared-device")).toBe(
      true,
    );
    expect(pushTokenRepo.delete).toHaveBeenCalledWith({
      userId: "old-user",
      token: "shared-device",
    });
  });

  describe("sendToUsers", () => {
    it("should query tokens and send multicast FCM push", async () => {
      pushTokenRepo.find.mockResolvedValue([
        { token: "token-1", userId: "user-1" },
        { token: "token-2", userId: "user-2" },
      ] as any);

      const mockSend = (messaging.getMessaging() as any)
        .sendEachForMulticast as jest.Mock;
      mockSend.mockResolvedValue({
        successCount: 2,
        failureCount: 0,
        responses: [{ success: true }, { success: true }],
      });

      await service.sendToUsers(["user-1", "user-2"], {
        title: "Nhắc nhở",
        body: "Sắp tới giờ xuất phát",
        data: { tripId: "trip-123" },
      });

      expect(pushTokenRepo.find).toHaveBeenCalled();
      expect(mockSend).toHaveBeenCalledWith(
        expect.objectContaining({
          tokens: ["token-1", "token-2"],
          notification: {
            title: "Nhắc nhở",
            body: "Sắp tới giờ xuất phát",
          },
          data: expect.objectContaining({ tripId: "trip-123" }),
        }),
      );
    });

    it("propagates delivery failure so the lifecycle job can retry", async () => {
      pushTokenRepo.find.mockResolvedValue([
        { token: "device", userId: "user" },
      ] as any);
      (messaging.getMessaging() as any).sendEachForMulticast.mockRejectedValue(
        new Error("provider unavailable"),
      );
      await expect(
        service.sendToUsers(["user"], { title: "Thông báo", body: "Nội dung" }),
      ).rejects.toThrow("Không thể gửi thông báo");
    });

    it("retries transient per-device failures instead of treating them as successful", async () => {
      pushTokenRepo.find.mockResolvedValue([
        { token: "device", userId: "user" },
      ] as any);
      (messaging.getMessaging() as any).sendEachForMulticast.mockResolvedValue({
        successCount: 0,
        failureCount: 1,
        responses: [
          { success: false, error: { code: "messaging/server-unavailable" } },
        ],
      });
      await expect(
        service.sendToUsers(["user"], { title: "Thông báo", body: "Nội dung" }),
      ).rejects.toThrow("Không thể gửi thông báo");
      expect(pushTokenRepo.delete).not.toHaveBeenCalled();
    });

    it("should clean up invalid tokens when FCM returns token-not-registered error", async () => {
      pushTokenRepo.find.mockResolvedValue([
        { token: "token-valid", userId: "user-1" },
        { token: "token-stale", userId: "user-2" },
      ] as any);

      const mockSend = (messaging.getMessaging() as any)
        .sendEachForMulticast as jest.Mock;
      mockSend.mockResolvedValue({
        successCount: 1,
        failureCount: 1,
        responses: [
          { success: true },
          {
            success: false,
            error: { code: "messaging/registration-token-not-registered" },
          },
        ],
      });

      await service.sendToUsers(["user-1", "user-2"], {
        title: "Nhắc nhở",
        body: "Thông báo",
      });

      expect(pushTokenRepo.delete).toHaveBeenCalledWith(
        expect.objectContaining({
          token: expect.anything(),
        }),
      );
    });
  });
});
