import { WalkingService } from './services/walking.service';
import { TripBaselineService } from './services/trip-baseline.service';
import { TripBaselineResolver } from './trip-baseline.resolver';
import { RouteProximityService } from './services/route-proximity.service';
import { SettingsModule } from '../settings/settings.module';
import { TripRoutingService } from './services/trip-routing.service';
import { Module } from '@nestjs/common';
import { GeocodingService } from './services/geocoding.service';
import { RoutingService } from './services/routing.service';
import { GeocodingResolver } from './geocoding.resolver';
import { RoutingResolver } from './routing.resolver';

@Module({
  imports: [SettingsModule],
  providers: [
    WalkingService,
    GeocodingService,
    RoutingService,
    TripBaselineService,
    TripBaselineResolver,
    RouteProximityService,
    TripRoutingService,
    GeocodingResolver,
    RoutingResolver,
  ],
  exports: [
    WalkingService,
    GeocodingService,
    RoutingService,
    TripRoutingService,
    TripBaselineService,
    RouteProximityService,
  ],
})
export class MapsModule {}
