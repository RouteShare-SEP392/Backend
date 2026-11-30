import { ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { AssistantConversation, AssistantPublicationPreview, AssistantTurnInput, AssistantTurnResult } from './assistant-chat.dto';
import { AssistantConversationService } from './services/assistant-conversation.service';
import { AssistantPublicationService } from './services/assistant-publication.service';
import { CreateTripInput } from '../trips/dto/create-trip.input';

@Resolver()
@UseGuards(GqlJwtGuard)
export class AssistantConversationResolver {
  constructor(
    private readonly conversations: AssistantConversationService,
    private readonly publication: AssistantPublicationService,
  ) {}

  @Mutation(() => AssistantPublicationPreview)
  previewAssistantPublication(@CurrentUser('id') owner: string, @Args('input') input: CreateTripInput) {
    return this.publication.preview(owner, input);
  }

  @Mutation(() => ID)
  async confirmAssistantPublication(
    @CurrentUser('id') owner: string,
    @Args('id', { type: () => ID }, new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return (await this.publication.confirm(owner, id)).id;
  }

  @Mutation(() => AssistantConversation)
  openAssistantConversation(@CurrentUser('id') owner: string) {
    return this.conversations.open(owner);
  }

  @Query(() => AssistantConversation)
  assistantConversation(@CurrentUser('id') owner: string, @Args('id', { type: () => ID }) id: string) {
    return this.conversations.get(owner, id);
  }

  @Mutation(() => AssistantTurnResult)
  sendAssistantTurn(@CurrentUser('id') owner: string, @Args('input') input: AssistantTurnInput) {
    return this.conversations.send(owner, input);
  }
}
