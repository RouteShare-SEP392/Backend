import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { App, initializeApp, getApps, cert } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import * as path from 'path';
import * as fs from 'fs';
import { UserPushToken } from './entities/user-push-token.entity';

export interface PushNotificationPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
}

@Injectable()
export class FirebaseNotificationService implements OnModuleInit {
  private readonly logger = new Logger(FirebaseNotificationService.name);
  private firebaseApp: App | null = null;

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
        path.join(process.cwd(), 'src/core/config/firebase-key.json'),
        path.join(__dirname, '../../core/config/firebase-key.json'),
        path.join(process.cwd(), 'firebase-key.json'),
      ].filter(Boolean) as string[];

      let resolvedPath: string | null = null;
      for (const p of possiblePaths) {
        if (fs.existsSync(p)) {
          resolvedPath = p;
          break;
        }
      }

      if (resolvedPath) {
        const serviceAccount = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
        this.firebaseApp = initializeApp({
          credential: cert(serviceAccount),
        });
        this.logger.log(`✅ Firebase Admin SDK khởi tạo thành công từ ${resolvedPath}`);
      } else {
        this.logger.warn(
          '⚠️ Không tìm thấy file firebase-key.json. Tính năng Push Notifications sẽ bị vô hiệu hóa tạm thời.',
        );
      }
    } catch (error: any) {
      this.logger.error(`❌ Lỗi khởi tạo Firebase Admin SDK: ${error?.message}`, error?.stack);
    }
  }

  /**
   * Đăng ký hoặc cập nhật Device Push Token của người dùng
   * Đảm bảo tính toàn vẹn: nếu thiết bị được chuyển đổi tài khoản, token được gán lại cho user mới
   */
  async registerToken(userId: string, token: string, deviceType?: string): Promise<boolean> {
    try {
      let pushToken = await this.pushTokenRepo.findOne({ where: { token } });

      if (pushToken) {
        pushToken.userId = userId;
        if (deviceType) {
          pushToken.deviceType = deviceType;
        }
      } else {
        pushToken = this.pushTokenRepo.create({
          userId,
          token,
          deviceType: deviceType || 'android',
        });
      }

      await this.pushTokenRepo.save(pushToken);
      this.logger.log(`📱 Đã lưu Push Token cho user: ${userId} (Thiết bị: ${deviceType || 'unknown'})`);
      return true;
    } catch (error: any) {
      this.logger.error(`Lỗi khi lưu Push Token: ${error?.message}`);
      return false;
    }
  }

  /**
   * Xóa Device Push Token khi người dùng đăng xuất
   */
  async unregisterToken(token: string): Promise<boolean> {
    try {
      await this.pushTokenRepo.delete({ token });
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
  async sendToUsers(userIds: string[], payload: PushNotificationPayload): Promise<void> {
    if (!userIds || userIds.length === 0) return;

    const apps = getApps();
    if (!this.firebaseApp && apps.length === 0) {
      this.logger.warn('Firebase Admin chưa được khởi tạo, bỏ qua gửi Push Notification.');
      return;
    }

    try {
      const records = await this.pushTokenRepo.find({
        where: { userId: In(userIds) },
      });

      if (records.length === 0) {
        this.logger.log(`Không tìm thấy Push Token nào cho danh sách ${userIds.length} user.`);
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
            channelId: 'routeshare_default',
          },
          android: {
            priority: 'high',
            notification: {
              channelId: 'routeshare_default',
              sound: 'default',
              priority: 'max',
              defaultSound: true,
              defaultVibrateTimings: true,
            },
          },
          apns: {
            payload: {
              aps: {
                sound: 'default',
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
                errorCode === 'messaging/registration-token-not-registered' ||
                errorCode === 'messaging/invalid-registration-token'
              ) {
                invalidTokens.push(tokensChunk[idx]);
              }
            }
          });

          if (invalidTokens.length > 0) {
            await this.pushTokenRepo.delete({ token: In(invalidTokens) });
            this.logger.warn(`🧹 Đã dọn dẹp ${invalidTokens.length} push tokens không còn hợp lệ khỏi CSDL.`);
          }
        }
      }
    } catch (error: any) {
      this.logger.error(`❌ Lỗi gửi thông báo FCM: ${error?.message}`, error?.stack);
    }
  }
}
