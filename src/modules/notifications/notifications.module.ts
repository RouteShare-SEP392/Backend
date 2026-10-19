import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserPushToken } from './entities/user-push-token.entity';
import { FirebaseNotificationService } from './services/firebase-notification.service';
import { NotificationsResolver } from './notifications.resolver';
import { NotificationListener } from './listeners/notification.listener';

@Module({
  imports: [TypeOrmModule.forFeature([UserPushToken])],
  providers: [FirebaseNotificationService, NotificationsResolver, NotificationListener],
  exports: [FirebaseNotificationService],
})
export class NotificationsModule {}
