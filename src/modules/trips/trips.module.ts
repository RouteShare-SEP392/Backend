import { ChatModule } from '../chat/chat.module';
import { RecurringPriorityService } from "./services/recurring/recurring-priority.service";
import { RecurringAutomationService } from './services/recurring/recurring-automation.service';
import { RecurringSchedulerService } from './services/recurring/recurring-scheduler.service';
import { RecurringCalendarService } from './services/recurring/recurring-calendar.service';
import { RecurringAuditService } from './services/recurring/recurring-audit.service';
import { RecurringAdminResolver } from './recurring-admin.resolver';
import { RecurringWorkOutboxService } from './services/recurring/recurring-work-outbox.service';
import { RecurringWorkDispatcherService } from './services/recurring/recurring-work-dispatcher.service';
import { RecurringPublicationProcessor } from './queues/recurring-publication.processor';
import { RECURRING_PUBLICATION_QUEUE } from './queues/recurring-publication.queue';
import { RECURRING_ENROLLMENT_QUEUE } from '../bookings/queues/recurring-enrollment.queue';
import { RecurringWorkOutbox } from "./entities/recurring-work-outbox.entity";
import { TripLifecycleSchedulerService } from "./services/lifecycle/trip-lifecycle-scheduler.service";
import { TripChangeItineraryService } from "./services/changes/trip-change-itinerary.service";
import { TripChangeEffectsService } from "./services/changes/trip-change-effects.service";
import { WalletsModule } from "../wallets/wallets.module";
import { TripChangeAuditService } from "./services/changes/trip-change-audit.service";
import { TripChangeAdminResolver } from "./trip-change-admin.resolver";
import { TripChange } from "./entities/trip-change.entity";
import { TripChangeService } from "./services/changes/trip-change.service";
import { TripChangeResolver } from "./trip-change.resolver";
import { RecurringTripsResolver } from "./recurring-trips.resolver";
import { RecurringTripsService } from "./services/recurring/recurring-trips.service";
import { RecurringTripTemplate } from "./entities/recurring-trip-template.entity";
import { RecurringTripBatch } from "./entities/recurring-trip-batch.entity";
import { RecurringTripOccurrence } from "./entities/recurring-trip-occurrence.entity";
import { RecurringTripTemplateChange } from "./entities/recurring-trip-template-change.entity";
import { TripPublicationService } from "./services/publication/trip-publication.service";
import { TripScheduleService } from "./services/publication/trip-schedule.service";
import { OperationEvidenceCleanupService } from "./services/lifecycle/operation-evidence-cleanup.service";
import { ActiveTripsResolver } from "./active-trips.resolver";
import { TripOperationService } from "./services/active/trip-operation.service";
import { TripPositionService } from "./services/active/trip-position.service";
import { ActiveTripQueryService } from "./services/active/active-trip-query.service";
import { ActivePassengerContactService } from "./services/active/active-passenger-contact.service";
import { ActiveItineraryService } from "./services/active/active-itinerary.service";
import { TripLifecycleRecovery } from "./services/lifecycle/trip-lifecycle-recovery.service";
import { TripNoShowService } from "./services/lifecycle/trip-no-show.service";
import { TripRouteLeg } from "./entities/trip-route-leg.entity";
import { TripLeg } from "./entities/trip-leg.entity";
import { TripSearchService } from "./services/search/trip-search.service";
import { TripRouteCandidatesService } from "./services/search/trip-route-candidates.service";
import { SettingsModule } from "../settings/settings.module";
import { TripPreviewService } from "./services/publication/trip-preview.service";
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
    WalletsModule,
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
      RecurringTripTemplateChange,
      RecurringWorkOutbox,
    ]),
    BullModule.registerQueue({
      name: TRIP_LIFECYCLE_QUEUE,
    },{name:RECURRING_PUBLICATION_QUEUE},{name:RECURRING_ENROLLMENT_QUEUE}),
    VehiclesModule,
    MapsModule,
    SettingsModule,
    DriversModule,
    NotificationsModule,
    ChatModule,
  ],
  providers: [
    RecurringPriorityService,
    RecurringAutomationService,
    RecurringSchedulerService,
    RecurringCalendarService,
    RecurringAuditService,
    RecurringAdminResolver,
    RecurringWorkOutboxService,
    RecurringWorkDispatcherService,
    RecurringPublicationProcessor,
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
    TripSearchService,
    RecurringPriorityService,
    RecurringWorkOutboxService,
    TripRouteCandidatesService,
    TripsService,
    BullModule,
    TripPositionService,
    ActiveItineraryService,
  ],
})
export class TripsModule {}
