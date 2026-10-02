import { Module } from '@nestjs/common';
import { GeocodingService } from './geocoding.service';
import { RoutingService } from './routing.service';
import { GeocodingResolver } from './geocoding.resolver';
import { RoutingResolver } from './routing.resolver';

@Module({
  providers: [
    GeocodingService,
    RoutingService,
    GeocodingResolver,
    RoutingResolver,
  ],
  exports: [GeocodingService, RoutingService],
})
export class MapsModule {}
