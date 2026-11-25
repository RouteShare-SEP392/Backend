import { UseGuards } from '@nestjs/common';
import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { AssistantConversation, AssistantTurnInput, AssistantTurnResult } from './assistant-chat.dto';
import { AssistantConversationService } from './services/assistant-conversation.service';

@Resolver()
@UseGuards(GqlJwtGuard)
export class AssistantConversationResolver {
  constructor(private readonly conversations: AssistantConversationService) {}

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
