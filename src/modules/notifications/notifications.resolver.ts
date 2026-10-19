import { Resolver, Mutation, Args } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { FirebaseNotificationService } from './services/firebase-notification.service';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@Resolver()
export class NotificationsResolver {
  constructor(private readonly notificationService: FirebaseNotificationService) {}

  @Mutation(() => Boolean, { description: 'Đăng ký hoặc cập nhật FCM Push Token cho thiết bị' })
  @UseGuards(GqlJwtGuard)
  async registerPushToken(
    @CurrentUser('id') userId: string,
    @Args('token') token: string,
    @Args('deviceType', { nullable: true }) deviceType?: string,
  ): Promise<boolean> {
    return this.notificationService.registerToken(userId, token, deviceType);
  }

  @Mutation(() => Boolean, { description: 'Hủy đăng ký FCM Push Token khi đăng xuất' })
  @UseGuards(GqlJwtGuard)
  async unregisterPushToken(@CurrentUser('id') userId: string, @Args('token') token: string): Promise<boolean> {
    return this.notificationService.unregisterToken(userId, token);
  }

  @Mutation(() => Boolean, { description: 'Gửi thử nghiệm Push Notification cho chính người dùng hiện tại' })
  @UseGuards(GqlJwtGuard)
  async sendTestNotification(
    @CurrentUser('id') userId: string,
    @Args('title', { nullable: true, defaultValue: 'RouteShare: Thử nghiệm thông báo 🔔' }) title?: string,
    @Args('body', { nullable: true, defaultValue: 'Đây là thông báo thử nghiệm từ hệ thống Firebase Cloud Messaging!' }) body?: string,
  ): Promise<boolean> {
    await this.notificationService.sendToUsers([userId], {
      title: title || 'RouteShare: Thử nghiệm thông báo 🔔',
      body: body || 'Đây là thông báo thử nghiệm từ hệ thống Firebase Cloud Messaging!',
      data: {
        type: 'TEST_NOTIFICATION',
        timestamp: new Date().toISOString(),
      },
    });
    return true;
  }
}
