import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { UserPushToken } from './entities/user-push-token.entity';
import { FirebaseNotificationService } from './services/firebase-notification.service';
import { NotificationsResolver } from './notifications.resolver';
import { DataSource } from 'typeorm';
import { NotificationInbox } from './services/notification-inbox.service';
import { NotificationInboxResolver } from './notification-inbox.resolver';
import { BookingNotificationService } from './services/booking-notification.service';
import { NotificationDeliveryService } from './services/notification-delivery.service';
import { BOOKING_NOTIFICATION_QUEUE, BookingNotificationQueue } from './queues/booking-notification.queue';
import { BookingNotificationProcessor } from './queues/booking-notification.processor';

@Module({
  imports: [TypeOrmModule.forFeature([UserPushToken]),
    BullModule.registerQueue({name: BOOKING_NOTIFICATION_QUEUE})],
  providers: [FirebaseNotificationService, NotificationsResolver, NotificationInboxResolver,
    BookingNotificationQueue, BookingNotificationProcessor,
    NotificationDeliveryService, BookingNotificationService,
    {provide:NotificationInbox,useFactory:(db:DataSource)=>new NotificationInbox(db),inject:[DataSource]}],
  exports: [FirebaseNotificationService, BookingNotificationService, BookingNotificationQueue,
    NotificationDeliveryService],
})
export class NotificationsModule {}
