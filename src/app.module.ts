import { ChatModule } from './modules/chat/chat.module';
import { SupportModule } from './modules/support/support.module';
import { AdminModule } from './modules/admin/admin.module';
import { AccountLocksModule } from './modules/account-locks/account-locks.module';
import { ReviewsModule } from "./modules/reviews/reviews.module";
import { SettingsModule } from "./modules/settings/settings.module";
import { Module } from "@nestjs/common";
import { AppConfigModule } from "./core/config/config.module";
import { DatabaseModule } from "./core/database/database.module";
import { AppGraphQLModule } from "./core/graphql/graphql.module";
import { EventsModule } from "./core/events";
import { RedisModule } from "./core/redis/redis.module";
import { ReadinessController } from "./core/health/readiness.controller";
import { MailModule } from "./core/mail/mail.module";
import { SmsModule } from "./core/sms/sms.module";
import { StorageModule } from "./core/storage/storage.module";
import { UsersModule } from "./modules/users/users.module";
import { AuthModule } from "./modules/auth/auth.module";
import { DriversModule } from "./modules/drivers/drivers.module";
import { VehiclesModule } from "./modules/vehicles/vehicles.module";
import { TripsModule } from "./modules/trips/trips.module";
import { MapsModule } from "./modules/maps/maps.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { BookingsModule } from "./modules/bookings/bookings.module";
import { AssistantModule } from "./modules/assistant/assistant.module";
import { DriverFeesModule } from './modules/driver-fees/driver-fees.module';

import { BullModule } from "@nestjs/bullmq";
import { ConfigService } from "@nestjs/config";

@Module({
  controllers: [ReadinessController],
  imports: [
    ReviewsModule,
    ChatModule,
    SupportModule,
    AdminModule,
    AccountLocksModule,
    AppConfigModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        connection: {
          host: configService.get<string>("REDIS_HOST", "localhost"),
          port: Number(configService.get<number>("REDIS_PORT", 6379)),
          password: configService.get<string>("REDIS_PASSWORD") || undefined,
          maxRetriesPerRequest: null,
        },
      }),
    }),
    DatabaseModule,
    AppGraphQLModule,
    EventsModule,
    RedisModule,
    MailModule,
    SmsModule,
    StorageModule,
    MapsModule,
    UsersModule,
    AuthModule,
    DriversModule,
    VehiclesModule,
    TripsModule,
    BookingsModule,
    AssistantModule,
    DriverFeesModule,
    SettingsModule,
    NotificationsModule,
  ],
})
export class AppModule {}
