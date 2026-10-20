import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from './entities/booking.entity';
import { Trip } from '../trips/entities/trip.entity';
import { TripStop } from '../trips/entities/trip-stop.entity';
import { Review } from '../reviews/entities/review.entity';
import { BookingsService } from './services/bookings.service';
import { BookingsResolver } from './bookings.resolver';

@Module({
  imports: [TypeOrmModule.forFeature([Booking, Trip, TripStop, Review])],
  providers: [BookingsService, BookingsResolver],
  exports: [BookingsService],
})
export class BookingsModule {}
