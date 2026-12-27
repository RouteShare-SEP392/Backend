import { Resolver, Mutation, Args } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { FirebaseNotificationService } from './services/firebase-notification.service';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AllowLockedAccount } from '../../common/decorators/allow-locked-account.decorator';

@Resolver()
export class NotificationsResolver {
  constructor(private readonly notificationService: FirebaseNotificationService) {}

  @AllowLockedAccount()
  @Mutation(() => Boolean, { description: 'Đăng ký hoặc cập nhật FCM Push Token cho thiết bị' })
  @UseGuards(GqlJwtGuard)
  async registerPushToken(
    @CurrentUser('id') userId: string,
    @Args('token') token: string,
    @Args('deviceType', { nullable: true }) deviceType?: string,
  ): Promise<boolean> {
    return this.notificationService.registerToken(userId, token, deviceType);
  }

  @AllowLockedAccount()
  @Mutation(() => Boolean, { description: 'Hủy đăng ký FCM Push Token khi đăng xuất' })
  @UseGuards(GqlJwtGuard)
  async unregisterPushToken(@CurrentUser('id') userId: string, @Args('token') token: string): Promise<boolean> {
    return this.notificationService.unregisterToken(userId, token);
  }
}
