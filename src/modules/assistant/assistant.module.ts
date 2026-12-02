import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MapsModule } from '../maps/maps.module';
import { TripsModule } from '../trips/trips.module';
import { BookingsModule } from '../bookings/bookings.module';
import { UsersModule } from '../users/users.module';
import { SettingsModule } from '../settings/settings.module';
import { AssistantPolicyService } from './services/assistant-policy.service';
import { AssistantAuthResolver } from './assistant-auth.resolver';
import { AssistantConversationResolver } from './assistant-conversation.resolver';
import { AssistantConversationService } from './services/assistant-conversation.service';
import { AssistantSessionService } from './services/assistant-session.service';
import { AssistantTokenService } from './services/assistant-token.service';
import { AssistantInterpretationClient } from './services/assistant-interpretation.client';
import { AssistantSearchService } from './services/assistant-search.service';
import { AssistantBookingReadService } from './services/assistant-booking-read.service';
import { DriversModule } from '../drivers/drivers.module';
import { DriverFeesModule } from '../driver-fees/driver-fees.module';
import { AssistantDriverReadService } from './services/assistant-driver-read.service';
import { AssistantPublicationService } from './services/assistant-publication.service';

@Module({
  imports: [AuthModule, MapsModule, TripsModule, BookingsModule, UsersModule, SettingsModule, DriversModule, DriverFeesModule],
  providers: [
    AssistantAuthResolver, AssistantTokenService, AssistantConversationResolver,
    AssistantConversationService, AssistantSessionService, AssistantInterpretationClient, AssistantSearchService,
    AssistantBookingReadService, AssistantPolicyService, AssistantDriverReadService, AssistantPublicationService,
  ],
})
export class AssistantModule {}
