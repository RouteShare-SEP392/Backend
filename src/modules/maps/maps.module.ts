import { TripBaselineService } from './trip-baseline.service';
import { TripBaselineResolver } from './trip-baseline.resolver';
import { RouteProximityService } from './route-proximity.service';
import { SettingsModule } from '../settings/settings.module';
import { TripRoutingService } from './trip-routing.service';
import { Module } from '@nestjs/common';
import { GeocodingService } from './geocoding.service';
import { RoutingService } from './routing.service';
import { GeocodingResolver } from './geocoding.resolver';
import { RoutingResolver } from './routing.resolver';

@Module({
  imports: [SettingsModule],
  providers: [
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
    GeocodingService,
    RoutingService,
    TripRoutingService,
    TripBaselineService,
    RouteProximityService,
  ],
})
export class MapsModule {}
