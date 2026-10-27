import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository, In } from "typeorm";
import { App, initializeApp, getApps, cert } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import * as path from "path";
import * as fs from "fs";
import { UserPushToken } from "../entities/user-push-token.entity";

export interface PushTokenResult {
  token: string;
  status: "success" | "invalid" | "transient" | "permanent";
  code?: string;
  retryAfterMs?: number;
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
}

@Injectable()
export class FirebaseNotificationService implements OnModuleInit {
  private readonly logger = new Logger(FirebaseNotificationService.name);
  private firebaseApp: App | null = null;

  async sendToTokens(
    tokens: string[],
    payload: PushNotificationPayload,
  ): Promise<PushTokenResult[]> {
    const app = this.firebaseApp || getApps()[0];
    if (!app)
      return tokens.map((token) => ({
        token,
        status: "permanent",
        code: "NOT_CONFIGURED",
      }));
    const results: PushTokenResult[] = [];
    for (let i = 0; i < tokens.length; i += 500) {
      const batch = tokens.slice(i, i + 500);
      try {
        const response = await getMessaging(app).sendEachForMulticast({
          tokens: batch,
          notification: { title: payload.title, body: payload.body },
          data: {
            ...payload.data,
            title: payload.title,
            body: payload.body,
            message: payload.body,
            channelId: "routeshare_default",
          },
          apns: { payload: { aps: { sound: "default" } } },
          android: {
            priority: "high",
            notification: { channelId: "routeshare_default", sound: "default" },
          },
        });
        response.responses.forEach((r, index) =>
          results.push(this.deviceResult(batch[index], r.success, r.error)),
        );
      } catch (error) {
        results.push(
          ...batch.map((token) => this.deviceResult(token, false, error)),
        );
      }
    }
    return results;
  }

  private deviceResult(
    token: string,
    success: boolean,
    error?: unknown,
  ): PushTokenResult {
    if (success) return { token, status: "success" };
    const provider = error as
      | { code?: string; httpResponse?: { headers?: Record<string, string> } }
      | undefined;
    const code = provider?.code ?? "PROVIDER_UNAVAILABLE";
    const invalid = [
      "messaging/registration-token-not-registered",
      "messaging/invalid-registration-token",
    ].includes(code);
    const permanent = [
      "messaging/authentication-error",
      "messaging/mismatched-credential",
      "messaging/invalid-argument",
      "messaging/invalid-package-name",
      "messaging/third-party-auth-error",
      "app/invalid-credential",
    ].includes(code);
    const rateLimited = [
      "messaging/quota-exceeded",
      "messaging/message-rate-exceeded",
      "messaging/device-message-rate-exceeded",
      "messaging/topics-message-rate-exceeded",
    ].includes(code);
    const header = provider?.httpResponse?.headers?.["retry-after"];
    const hinted = header
      ? /^\d+$/.test(header)
        ? Number(header) * 1000
        : Date.parse(header) - Date.now()
      : 0;
    const delay = Math.max(
      rateLimited ? 60000 : 0,
      Number.isFinite(hinted) ? hinted : 0,
    );
    return {
      token,
      status: invalid ? "invalid" : permanent ? "permanent" : "transient",
      ...(permanent || rateLimited ? { code } : {}),
      ...(delay > 0 ? { retryAfterMs: delay } : {}),
    };
  }

  constructor(
    @InjectRepository(UserPushToken)
    private readonly pushTokenRepo: Repository<UserPushToken>,
  ) {}

  onModuleInit() {
    this.initFirebase();
  }

  /**
   * Khởi tạo Firebase Admin SDK với Service Account JSON
   */
  private initFirebase() {
    try {
      const apps = getApps();
      if (apps.length > 0) {
        this.firebaseApp = apps[0];
        return;
      }

      const possiblePaths = [
        process.env.FIREBASE_CREDENTIALS_PATH,
        path.join(process.cwd(), "src/core/config/firebase-key.json"),
        path.join(__dirname, "../../../core/config/firebase-key.json"),
        path.join(process.cwd(), "firebase-key.json"),
      ].filter(Boolean) as string[];

      let resolvedPath: string | null = null;
      for (const p of possiblePaths) {
        if (fs.existsSync(p)) {
          resolvedPath = p;
          break;
        }
      }

      if (resolvedPath) {
        const serviceAccount = JSON.parse(
          fs.readFileSync(resolvedPath, "utf8"),
        );
        this.firebaseApp = initializeApp({
          credential: cert(serviceAccount),
        });
        this.logger.log(
          `✅ Firebase Admin SDK khởi tạo thành công từ ${resolvedPath}`,
        );
      } else {
        this.logger.warn(
          "⚠️ Không tìm thấy file firebase-key.json. Tính năng Push Notifications sẽ bị vô hiệu hóa tạm thời.",
        );
      }
    } catch (error: any) {
      this.logger.error(
        `❌ Lỗi khởi tạo Firebase Admin SDK: ${error?.message}`,
        error?.stack,
      );
    }
  }

  /**
   * Đăng ký hoặc cập nhật Device Push Token của người dùng
   * Đảm bảo tính toàn vẹn: nếu thiết bị được chuyển đổi tài khoản, token được gán lại cho user mới
   */
  async registerToken(
    userId: string,
    token: string,
    deviceType?: string,
  ): Promise<boolean> {
    try {
      await this.pushTokenRepo.upsert(
        { userId, token, deviceType: deviceType || "android" },
        ["token"],
      );
      this.logger.log(
        `📱 Đã lưu Push Token cho user: ${userId} (Thiết bị: ${deviceType || "unknown"})`,
      );
      return true;
    } catch (error: any) {
      this.logger.error(`Lỗi khi lưu Push Token: ${error?.message}`);
      return false;
    }
  }

  /**
   * Xóa Device Push Token khi người dùng đăng xuất
   */
  async unregisterToken(userId: string, token: string): Promise<boolean> {
    try {
      await this.pushTokenRepo.delete({ userId, token });
      this.logger.log(`🗑️ Đã xóa Push Token khỏi hệ thống.`);
      return true;
    } catch (error: any) {
      this.logger.error(`Lỗi khi xóa Push Token: ${error?.message}`);
      return false;
    }
  }

  /**
   * Gửi Push Notification đa điểm (Multicast) tới danh sách người dùng
   */
  async sendToUsers(
    userIds: string[],
    payload: PushNotificationPayload,
  ): Promise<void> {
    if (!userIds || userIds.length === 0) return;

    const apps = getApps();
    if (!this.firebaseApp && apps.length === 0) {
      throw new Error("Dịch vụ thông báo chưa sẵn sàng. Vui lòng thử lại sau.");
    }

    try {
      const records = await this.pushTokenRepo.find({
        where: { userId: In(userIds) },
      });

      if (records.length === 0) {
        this.logger.log(
          `Không tìm thấy Push Token nào cho danh sách ${userIds.length} user.`,
        );
        return;
      }

      const allTokens = Array.from(new Set(records.map((r) => r.token)));
      const chunkSize = 500; // FCM multicast batch limit
      const messagingApp = this.firebaseApp || apps[0];

      for (let i = 0; i < allTokens.length; i += chunkSize) {
        const tokensChunk = allTokens.slice(i, i + chunkSize);

        const response = await getMessaging(messagingApp).sendEachForMulticast({
          tokens: tokensChunk,
          notification: {
            title: payload.title,
            body: payload.body,
          },
          data: {
            ...(payload.data || {}),
            title: payload.title,
            body: payload.body,
            message: payload.body,
            channelId: "routeshare_default",
          },
          android: {
            priority: "high",
            notification: {
              channelId: "routeshare_default",
              sound: "default",
              priority: "max",
              defaultSound: true,
              defaultVibrateTimings: true,
            },
          },
          apns: {
            payload: {
              aps: {
                sound: "default",
                badge: 1,
              },
            },
          },
        });

        this.logger.log(
          `📢 Gửi FCM thành công: ${response.successCount}/${tokensChunk.length} thiết bị (Thất bại: ${response.failureCount})`,
        );

        // Tự động dọn dẹp các token hết hạn / bị người dùng gỡ app
        if (response.failureCount > 0) {
          const invalidTokens: string[] = [];
          response.responses.forEach((resp, idx) => {
            if (!resp.success) {
              const errorCode = resp.error?.code;
              if (
                errorCode === "messaging/registration-token-not-registered" ||
                errorCode === "messaging/invalid-registration-token"
              ) {
                invalidTokens.push(tokensChunk[idx]);
              }
            }
          });

          if (invalidTokens.length > 0) {
            await this.pushTokenRepo.delete({ token: In(invalidTokens) });
            this.logger.warn(
              `🧹 Đã dọn dẹp ${invalidTokens.length} push tokens không còn hợp lệ khỏi CSDL.`,
            );
          }
          if (response.failureCount > invalidTokens.length) {
            throw new Error(
              "Một số thông báo chưa được gửi. Vui lòng thử lại sau.",
            );
          }
        }
      }
    } catch (error: any) {
      this.logger.error(
        `❌ Lỗi gửi thông báo FCM: ${error?.message}`,
        error?.stack,
      );
      throw new Error("Không thể gửi thông báo. Vui lòng thử lại sau.");
    }
  }
}
