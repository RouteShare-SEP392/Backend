import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TripsService } from './trips.service';
import { TripsResolver } from './trips.resolver';
import { Trip } from './entities/trip.entity';
import { TripStop } from './entities/trip-stop.entity';
import { TripPricing } from './entities/trip-pricing.entity';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { RoutingModule } from '../../core/routing/routing.module';
import { DriversModule } from '../drivers/drivers.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Trip, TripStop, TripPricing]),
    VehiclesModule,
    RoutingModule,
    DriversModule,
  ],
  providers: [TripsService, TripsResolver],
  exports: [TripsService],
})
export class TripsModule {}
