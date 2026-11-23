import { ChatPushDeliveryService } from './services/chat-push-delivery.service';
import {
  NOTIFICATION_PUSH_QUEUE,
  NotificationPushQueue,
} from "./queues/notification-push.queue";
import { NotificationPushProcessor } from "./queues/notification-push.processor";
import { NotificationPushDispatcher } from "./services/notification-push-dispatcher.service";
import { NotificationPushOutboxService } from "./services/notification-push-outbox.service";
import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { BullModule } from "@nestjs/bullmq";
import { UserPushToken } from "./entities/user-push-token.entity";
import { FirebaseNotificationService } from "./services/firebase-notification.service";
import { NotificationsResolver } from "./notifications.resolver";
import { DataSource } from "typeorm";
import { NotificationInbox } from "./services/notification-inbox.service";
import { NotificationInboxResolver } from "./notification-inbox.resolver";
import { BookingNotificationService } from "./services/booking-notification.service";
import { NotificationDeliveryService } from "./services/notification-delivery.service";

@Module({
  imports: [
    TypeOrmModule.forFeature([UserPushToken]),
    BullModule.registerQueue({ name: NOTIFICATION_PUSH_QUEUE }),
  ],
  providers: [
    FirebaseNotificationService,
    ChatPushDeliveryService,
    NotificationsResolver,
    NotificationInboxResolver,
    NotificationPushQueue,
    NotificationPushProcessor,
    NotificationPushDispatcher,
    NotificationPushOutboxService,
    { provide: "NotificationPushQueue", useExisting: NotificationPushQueue },
    NotificationDeliveryService,
    BookingNotificationService,
    {
      provide: NotificationInbox,
      useFactory: (db: DataSource) => new NotificationInbox(db),
      inject: [DataSource],
    },
  ],
  exports: [
    FirebaseNotificationService,
    ChatPushDeliveryService,
    BookingNotificationService,
    NotificationDeliveryService,
  ],
})
export class NotificationsModule {}
