import { MapsModule } from '../maps/maps.module';
import { BookingMeetingLabelsService } from './services/booking-meeting-labels.service';
import { BookingWriterService } from "./services/booking-writer.service";
import { BookingWalletQuoteService } from "./services/booking-wallet-quote.service";
import { BookingWalletSettlementService } from "./services/booking-wallet-settlement.service";
import { WalletsModule } from "../wallets/wallets.module";
import { BullModule } from "@nestjs/bullmq";
import { BookingReceiptDocumentResolver } from "./booking-receipt-document.resolver";
import { BookingReceiptDocumentService, BOOKING_RECEIPT_QUEUE } from "./services/receipts/booking-receipt-document.service";
import { BookingReceiptProcessor, BookingReceiptRecovery } from "./queues/booking-receipt.processor";
import { RecurringEnrollmentService } from "./services/recurring/recurring-enrollment.service";
import { RecurringEnrollmentQueryService } from "./services/recurring/recurring-enrollment-query.service";
import { RecurringEnrollmentCancellationService } from "./services/recurring/recurring-enrollment-cancellation.service";
import { RecurringBookingService } from "./services/recurring/recurring-booking.service";
import { RecurringEnrollmentsResolver } from "./recurring-enrollments.resolver";
import { RecurringEnrollmentProcessor } from "./queues/recurring-enrollment.processor";
import { RecurringTripEnrollment } from "./entities/recurring-trip-enrollment.entity";
import { RecurringTripEnrollmentException } from "./entities/recurring-trip-enrollment-exception.entity";
import { RecurringTripEnrollmentOccurrence } from "./entities/recurring-trip-enrollment-occurrence.entity";
import { RecurringTripEnrollmentChange } from "./entities/recurring-trip-enrollment-change.entity";
import { BoardingCodeService } from "./services/boarding-code.service";
import { BookingOperationContextService } from "./services/booking-operation-context.service";
import { BookingOperationService } from "./services/booking-operation.service";
import { FinalizedFareService } from "./services/finalized-fare.service";
import { JourneyFareService } from "./services/journey-fare.service";
import { BookingReceiptService } from "./services/booking-receipt.service";
import { DriverFeesModule } from "../driver-fees/driver-fees.module";
import { DirectBankTransferService } from "./services/direct-bank-transfer.service";
import { EarlyDropoffService } from "./services/early-dropoff.service";
import { TripInterruptionService } from "./services/journey/trip-interruption.service";
import { TripJourneyOperationService } from "./services/journey/trip-journey-operation.service";
import { BookingOperationsResolver } from "./booking-operations.resolver";
import { TripsModule } from "../trips/trips.module";
import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { SettingsModule } from "../settings/settings.module";
import { Booking } from "./entities/booking.entity";
import { BookingSegment } from "./entities/booking-segment.entity";
import { DriverProfile } from "../drivers/entities/driver-profile.entity";
import { Vehicle } from "../vehicles/entities/vehicle.entity";
import { BookingsResolver } from "./bookings.resolver";
import { BookingCommandService } from "./services/booking-command.service";
import { BookingQueryService } from "./services/booking-query.service";
import { BookingRouteService } from "./services/booking-route.service";
import { NotificationsModule } from "../notifications/notifications.module";
import { PendingBookingExpiryService } from "./services/pending-booking-expiry.service";
import { BookingExpiryPoller } from "./services/booking-expiry-poller.service";
import { PendingCapacityService } from "./services/pending-capacity.service";
import { BookingPreviewService } from "./services/booking-preview.service";
import { DriverTripSummaryService } from "./services/driver-trip-summary.service";
import { RepeatPassengerPreferencesResolver } from "./repeat-passenger-preferences.resolver";
import { RepeatPassengerPreferencesService } from "./services/repeat-passenger-preferences.service";

@Module({
  imports: [
    BullModule.registerQueue({ name: BOOKING_RECEIPT_QUEUE }),
    TripsModule,
    MapsModule,
    DriverFeesModule,
    WalletsModule,
    TypeOrmModule.forFeature([
      Booking,
      BookingSegment,
      DriverProfile,
      Vehicle,
      RecurringTripEnrollment,
      RecurringTripEnrollmentException,
      RecurringTripEnrollmentOccurrence,
      RecurringTripEnrollmentChange,
    ]),
    SettingsModule,
    NotificationsModule,
  ],
  providers: [
    BookingReceiptDocumentResolver,
    BookingReceiptDocumentService,
    BookingReceiptProcessor,
    BookingReceiptRecovery,
    RepeatPassengerPreferencesResolver,
    RepeatPassengerPreferencesService,
    RecurringEnrollmentService,
    RecurringEnrollmentQueryService,
    RecurringEnrollmentCancellationService,
    RecurringBookingService,
    RecurringEnrollmentsResolver,
    RecurringEnrollmentProcessor,
    BoardingCodeService,
    BookingOperationContextService,
    BookingOperationService,
    FinalizedFareService,
    JourneyFareService,
    BookingReceiptService,
    DirectBankTransferService,
    EarlyDropoffService,
    TripInterruptionService,
    TripJourneyOperationService,
    BookingOperationsResolver,
    BookingsResolver,
    BookingCommandService,
    BookingWriterService,
    BookingMeetingLabelsService,
    BookingWalletQuoteService,
    BookingWalletSettlementService,
    BookingQueryService,
    DriverTripSummaryService,
    BookingRouteService,
    BookingPreviewService,
    PendingCapacityService,
    PendingBookingExpiryService,
    BookingExpiryPoller,
  ],
  exports: [BookingCommandService, BookingQueryService, RecurringEnrollmentQueryService],
})
export class BookingsModule {}
