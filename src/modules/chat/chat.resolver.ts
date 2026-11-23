import { ChatMessageService } from './services/chat-message.service';
import { UseGuards } from '@nestjs/common';
import { Args, ID, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { BookingChatHistory, BookingChatMessage, ChatInboxItem } from './dto/booking-chat-history.dto';
import { ChatHistoryService } from './services/chat-history.service';

@Resolver()
@UseGuards(GqlJwtGuard)
export class ChatResolver {
  constructor(
    private readonly history: ChatHistoryService,
    private readonly messages: ChatMessageService,
  ) {}

  @Mutation(() => Boolean)
  hideChatForMe(
    @CurrentUser('id') actor: string,
    @Args('conversationId', { type: () => ID }) conversationId: string,
  ): Promise<boolean> {
    return this.messages.hideForMe(actor, conversationId);
  }

  @Query(() => Int)
  myUnreadChatCount(@CurrentUser('id') actor: string): Promise<number> {
    return this.history.unreadCount(actor);
  }

  @Query(() => [ChatInboxItem])
  myChatInbox(
    @CurrentUser('id') actor: string,
    @Args('offset', { type: () => Int, defaultValue: 0 }) offset: number,
  ): Promise<ChatInboxItem[]> {
    return this.history.inbox(actor, offset);
  }

  @Mutation(() => BookingChatMessage)
  sendBookingChatMessage(
    @CurrentUser('id') actor: string,
    @Args('conversationId', { type: () => ID }) conversationId: string,
    @Args('clientRequestId', { type: () => ID }) clientRequestId: string,
    @Args('text') text: string,
  ): Promise<BookingChatMessage> {
    return this.messages.send(actor, conversationId, clientRequestId, text);
  }

  @Mutation(() => Boolean)
  markBookingChatRead(
    @CurrentUser('id') actor: string,
    @Args('conversationId', { type: () => ID }) conversationId: string,
    @Args('throughMessageId', { type: () => ID }) throughMessageId: string,
  ): Promise<boolean> {
    return this.messages.markRead(actor, conversationId, throughMessageId);
  }

  @Query(() => BookingChatHistory)
  bookingChatHistory(
    @CurrentUser('id') actor: string,
    @Args('bookingId', { type: () => ID }) bookingId: string,
    @Args('first', { type: () => Int, defaultValue: 20 }) first: number,
    @Args('before', { type: () => String, nullable: true }) before?: string,
    @Args('after', { type: () => String, nullable: true }) after?: string,
  ): Promise<BookingChatHistory> {
    return this.history.list(actor, bookingId, first, before ?? undefined, after ?? undefined);
  }

  @Query(() => BookingChatHistory)
  enrollmentChatHistory(
    @CurrentUser('id') actor: string,
    @Args('enrollmentId', { type: () => ID }) enrollmentId: string,
    @Args('first', { type: () => Int, defaultValue: 20 }) first: number,
    @Args('before', { type: () => String, nullable: true }) before?: string,
    @Args('after', { type: () => String, nullable: true }) after?: string,
  ): Promise<BookingChatHistory> {
    return this.history.listEnrollment(actor, enrollmentId, first, before ?? undefined, after ?? undefined);
  }
}
