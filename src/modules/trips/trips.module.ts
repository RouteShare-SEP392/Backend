import { TripLifecycleRecovery } from './services/trip-lifecycle-recovery.service';
import { TripNoShowService } from './services/trip-no-show.service';
import { TripRouteLeg } from './entities/trip-route-leg.entity';
import { TripLeg } from './entities/trip-leg.entity';
import { TripSearchService } from './services/trip-search.service';
import { PassengerSearchBehaviorService } from './services/passenger-search-behavior.service';
import { TripRouteCandidatesService } from './services/trip-route-candidates.service';
import { SettingsModule } from '../settings/settings.module';
import { TripPreviewService } from './services/trip-preview.service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TripsService } from './services/trips.service';
import { TripsResolver } from './trips.resolver';
import { Trip } from './entities/trip.entity';
import { TripStop } from './entities/trip-stop.entity';
import { TripPricing } from './entities/trip-pricing.entity';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { MapsModule } from '../maps/maps.module';
import { DriversModule } from '../drivers/drivers.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuthModule } from '../auth/auth.module';

import { BullModule } from '@nestjs/bullmq';
import { TRIP_LIFECYCLE_QUEUE } from './queues/trip-lifecycle.constants';
import { TripLifecycleProcessor } from './queues/trip-lifecycle.processor';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Trip,
      TripStop,
      TripPricing,
      TripRouteLeg,
      TripLeg,
    ]),
    BullModule.registerQueue({
      name: TRIP_LIFECYCLE_QUEUE,
    }),
    VehiclesModule,
    MapsModule,
    SettingsModule,
    DriversModule,
    NotificationsModule,
    AuthModule,
  ],
  providers: [
    TripPreviewService,
    TripsService,
    TripSearchService,
    PassengerSearchBehaviorService,
    TripRouteCandidatesService,
    TripsResolver,
    TripLifecycleProcessor,
    TripNoShowService,
    TripLifecycleRecovery,
  ],
  exports: [TripsService, BullModule],
})
export class TripsModule {}
