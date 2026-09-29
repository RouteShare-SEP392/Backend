import { Module } from '@nestjs/common';
import { AppConfigModule } from './core/config/config.module';
import { DatabaseModule } from './core/database/database.module';
import { AppGraphQLModule } from './core/graphql/graphql.module';
import { EventsModule } from './core/events';
import { RedisModule } from './core/redis/redis.module';
import { MailModule } from './core/mail/mail.module';
import { SmsModule } from './core/sms/sms.module';
import { StorageModule } from './core/storage/storage.module';
import { UsersModule } from './modules/users/users.module';
import { AuthModule } from './modules/auth/auth.module';
import { DriversModule } from './modules/drivers/drivers.module';
import { VehiclesModule } from './modules/vehicles/vehicles.module';
import { TripsModule } from './modules/trips/trips.module';
import { RoutingModule } from './core/routing/routing.module';
import { GeocodingModule } from './core/geocoding/geocoding.module';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    AppGraphQLModule,
    EventsModule,
    RedisModule,
    MailModule,
    SmsModule,
    StorageModule,
    RoutingModule,
    GeocodingModule,
    UsersModule,
    AuthModule,
    DriversModule,
    VehiclesModule,
    TripsModule,
  ],
})
export class AppModule {}
