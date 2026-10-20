import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserPushToken } from './entities/user-push-token.entity';
import { FirebaseNotificationService } from './services/firebase-notification.service';
import { NotificationsResolver } from './notifications.resolver';
import { NotificationListener } from './listeners/notification.listener';
import { DataSource } from 'typeorm';
import { NotificationInbox } from './services/notification-inbox.service';
import { NotificationInboxResolver } from './notification-inbox.resolver';

@Module({
  imports: [TypeOrmModule.forFeature([UserPushToken])],
  providers: [FirebaseNotificationService, NotificationsResolver, NotificationListener, NotificationInboxResolver,
    {provide:NotificationInbox,useFactory:(db:DataSource)=>new NotificationInbox(db),inject:[DataSource]}],
  exports: [FirebaseNotificationService],
})
export class NotificationsModule {}
