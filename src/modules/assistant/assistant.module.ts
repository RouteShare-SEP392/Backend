import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MapsModule } from '../maps/maps.module';
import { TripsModule } from '../trips/trips.module';
import { AssistantAuthResolver } from './assistant-auth.resolver';
import { AssistantConversationResolver } from './assistant-conversation.resolver';
import { AssistantConversationService } from './services/assistant-conversation.service';
import { AssistantSessionService } from './services/assistant-session.service';
import { AssistantTokenService } from './services/assistant-token.service';
import { AssistantInterpretationClient } from './services/assistant-interpretation.client';
import { AssistantSearchService } from './services/assistant-search.service';

@Module({
  imports: [AuthModule, MapsModule, TripsModule],
  providers: [
    AssistantAuthResolver, AssistantTokenService, AssistantConversationResolver,
    AssistantConversationService, AssistantSessionService, AssistantInterpretationClient, AssistantSearchService,
  ],
})
export class AssistantModule {}
