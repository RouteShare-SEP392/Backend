import { TripsModule } from "../trips/trips.module";
import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { SettingsModule } from "../settings/settings.module";
import { Booking } from "./entities/booking.entity";
import { BookingSegment } from "./entities/booking-segment.entity";
import { BookingsResolver } from "./bookings.resolver";
import { BookingCommandService } from "./services/booking-command.service";
import { BookingQueryService } from "./services/booking-query.service";
import { BookingRouteService } from "./services/booking-route.service";
import { NotificationsModule } from "../notifications/notifications.module";
import { PendingBookingExpiryService } from "./services/pending-booking-expiry.service";
import { BookingExpiryPoller } from "./services/booking-expiry-poller.service";
import { PendingCapacityService } from "./services/pending-capacity.service";
import { BookingPreviewService } from "./services/booking-preview.service";
import { TripRouteCandidatesService } from "../trips/services/trip-route-candidates.service";
import { DriverTripSummaryService } from "./services/driver-trip-summary.service";

@Module({
  imports: [
    TripsModule,
    TypeOrmModule.forFeature([Booking, BookingSegment]),
    SettingsModule,
    NotificationsModule,
  ],
  providers: [
    BookingsResolver,
    BookingCommandService,
    BookingQueryService,
    DriverTripSummaryService,
    BookingRouteService,
    BookingPreviewService,
    TripRouteCandidatesService,
    PendingCapacityService,
    PendingBookingExpiryService,
    BookingExpiryPoller,
  ],
  exports: [BookingCommandService],
})
export class BookingsModule {}
