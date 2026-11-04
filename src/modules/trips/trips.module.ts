import { TripLifecycleSchedulerService } from "./services/trip-lifecycle-scheduler.service";
import { TripChangeItineraryService } from "./services/changes/trip-change-itinerary.service";
import { TripChangeEffectsService } from "./services/changes/trip-change-effects.service";
import { TripChangeAuditService } from "./services/trip-change-audit.service";
import { TripChangeAdminResolver } from "./trip-change-admin.resolver";
import { TripChange } from "./entities/trip-change.entity";
import { TripChangeService } from "./services/trip-change.service";
import { TripChangeResolver } from "./trip-change.resolver";
import { RecurringTripsResolver } from "./recurring-trips.resolver";
import { RecurringTripsService } from "./services/recurring-trips.service";
import { RecurringTripTemplate } from "./entities/recurring-trip-template.entity";
import { RecurringTripBatch } from "./entities/recurring-trip-batch.entity";
import { RecurringTripOccurrence } from "./entities/recurring-trip-occurrence.entity";
import { TripPublicationService } from "./services/trip-publication.service";
import { TripScheduleService } from "./services/trip-schedule.service";
import { OperationEvidenceCleanupService } from "./services/operation-evidence-cleanup.service";
import { ActiveTripsResolver } from "./active-trips.resolver";
import { TripOperationService } from "./services/trip-operation.service";
import { TripPositionService } from "./services/trip-position.service";
import { ActiveTripQueryService } from "./services/active-trip-query.service";
import { ActivePassengerContactService } from "./services/active-passenger-contact.service";
import { ActiveItineraryService } from "./services/active-itinerary.service";
import { TripLifecycleRecovery } from "./services/trip-lifecycle-recovery.service";
import { TripNoShowService } from "./services/trip-no-show.service";
import { TripRouteLeg } from "./entities/trip-route-leg.entity";
import { TripLeg } from "./entities/trip-leg.entity";
import { TripSearchService } from "./services/trip-search.service";
import { TripRouteCandidatesService } from "./services/trip-route-candidates.service";
import { SettingsModule } from "../settings/settings.module";
import { TripPreviewService } from "./services/trip-preview.service";
import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { TripsService } from "./services/trips.service";
import { TripsResolver } from "./trips.resolver";
import { Trip } from "./entities/trip.entity";
import { TripStop } from "./entities/trip-stop.entity";
import { TripPricing } from "./entities/trip-pricing.entity";
import { VehiclesModule } from "../vehicles/vehicles.module";
import { MapsModule } from "../maps/maps.module";
import { DriversModule } from "../drivers/drivers.module";
import { NotificationsModule } from "../notifications/notifications.module";

import { BullModule } from "@nestjs/bullmq";
import { TRIP_LIFECYCLE_QUEUE } from "./queues/trip-lifecycle.constants";
import { TripLifecycleProcessor } from "./queues/trip-lifecycle.processor";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Trip,
      TripStop,
      TripPricing,
      TripRouteLeg,
      TripLeg,
      TripChange,
      RecurringTripTemplate,
      RecurringTripBatch,
      RecurringTripOccurrence,
    ]),
    BullModule.registerQueue({
      name: TRIP_LIFECYCLE_QUEUE,
    }),
    VehiclesModule,
    MapsModule,
    SettingsModule,
    DriversModule,
    NotificationsModule,
  ],
  providers: [
    TripChangeService,
    TripChangeItineraryService,
    TripChangeEffectsService,
    TripChangeAuditService,
    TripChangeAdminResolver,
    TripChangeResolver,
    RecurringTripsService,
    RecurringTripsResolver,
    OperationEvidenceCleanupService,
    ActiveTripsResolver,
    TripOperationService,
    TripPositionService,
    ActiveTripQueryService,
    ActivePassengerContactService,
    ActiveItineraryService,
    TripPreviewService,
    TripsService,
    TripPublicationService,
    TripScheduleService,
    TripSearchService,
    TripRouteCandidatesService,
    TripsResolver,
    TripLifecycleProcessor,
    TripLifecycleSchedulerService,
    TripNoShowService,
    TripLifecycleRecovery,
  ],
  exports: [
    TripRouteCandidatesService,
    TripsService,
    BullModule,
    TripPositionService,
    ActiveItineraryService,
  ],
})
export class TripsModule {}
