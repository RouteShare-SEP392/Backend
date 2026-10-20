import { Module, OnApplicationShutdown } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MessagingWorker } from './core/messaging/queues/messaging-worker';
import { MessagingHealth } from './core/messaging/services/messaging-health.service';
import { PushDeliveryService } from './modules/notifications/services/push-delivery.service';
import { FirebaseNotificationService } from './modules/notifications/services/firebase-notification.service';
import { UserPushToken } from './modules/notifications/entities/user-push-token.entity';
import { MessagingPublisherModule } from './core/messaging/messaging-publisher.module';
import { MESSAGE_PUBLISHER } from './core/messaging/constants/messaging.tokens';
import { MessagePublisher } from './core/messaging/interfaces/message-publisher.interface';
import { RabbitPublisherChannel } from './core/messaging/adapters/rabbit-publisher-channel';
class WorkerDatabase extends DataSource implements OnApplicationShutdown {
    async onApplicationShutdown() {
        if (this.isInitialized)
            await this.destroy();
    }
}
@Module({ imports: [MessagingPublisherModule], providers: [
        { provide: DataSource, useFactory: async () => {
                for (const key of ['DB_HOST', 'DB_USERNAME', 'DB_PASSWORD', 'DB_DATABASE'])
                    if (!process.env[key])
                        throw new Error(`Thiếu ${key}.`);
                const port = Number(process.env.DB_PORT || 5432);
                if (!Number.isInteger(port) || port < 1 || port > 65535)
                    throw new Error('DB_PORT không hợp lệ.');
                return new WorkerDatabase({ type: 'postgres', host: process.env.DB_HOST, port,
                    username: process.env.DB_USERNAME, password: process.env.DB_PASSWORD, database: process.env.DB_DATABASE,
                    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : false, entities: [], synchronize: false }).initialize();
            } },
        { provide: FirebaseNotificationService, useFactory: (db: DataSource) => new FirebaseNotificationService(db.getRepository(UserPushToken)), inject: [DataSource] },
        { provide: PushDeliveryService, useFactory: (db: DataSource, fcm: FirebaseNotificationService) => new PushDeliveryService(db, fcm), inject: [DataSource, FirebaseNotificationService] },
        { provide: MessagingHealth, useFactory: (db: DataSource) => new MessagingHealth(db), inject: [DataSource] },
        { provide: MessagingWorker, useFactory: (db: DataSource, push: PushDeliveryService, health: MessagingHealth, publisher: MessagePublisher, channels: RabbitPublisherChannel) => new MessagingWorker(db, push, health, publisher, channels), inject: [DataSource, PushDeliveryService, MessagingHealth, MESSAGE_PUBLISHER, RabbitPublisherChannel] },
    ] })
export class WorkerModule {
}
