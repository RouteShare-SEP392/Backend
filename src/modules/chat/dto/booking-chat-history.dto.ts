import { Field, GraphQLISODateTime, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class BookingChatMessage {
  @Field(() => ID) id: string;
  @Field() position: string;
  @Field(() => ID, { nullable: true }) senderId: string | null;
  @Field(() => String, { nullable: true }) body: string | null;
  @Field(() => String, { nullable: true }) milestone: string | null;
  @Field(() => GraphQLISODateTime) createdAt: Date;
}

@ObjectType()
export class BookingChatHistory {
  @Field(() => ID) conversationId: string;
  @Field() canSend: boolean;
  @Field(() => Int, { nullable: true }) accessRemainingMs: number | null;
  @Field(() => Int, { nullable: true }) sendRemainingMs: number | null;
  @Field() counterpartName: string;
  @Field(() => String, { nullable: true }) counterpartAvatarUrl?: string | null;
  @Field(() => Boolean, { nullable: true }) counterpartIsDriver?: boolean;
  @Field(() => GraphQLISODateTime, { nullable: true }) departureTime: Date | null;
  @Field(() => GraphQLISODateTime, { nullable: true }) plannedPickupTime: Date | null;
  @Field(() => [Int], { nullable: true }) approvedWeekdays: number[] | null;
  @Field(() => String, { nullable: true }) pickupLabel?: string | null;
  @Field(() => String, { nullable: true }) dropoffLabel?: string | null;
  @Field(() => Int) unreadCount: number;
  @Field(() => String, { nullable: true }) nextCursor: string | null;
  @Field(() => [BookingChatMessage]) messages: BookingChatMessage[];
}

@ObjectType()
export class ChatInboxItem {
  @Field(() => String, { nullable: true }) avatarUrl: string | null;
  @Field() counterpartIsDriver: boolean;
  @Field() isRecurring: boolean;
  @Field(() => ID) id: string;
  @Field(() => ID, { nullable: true }) bookingId: string | null;
  @Field(() => ID, { nullable: true }) enrollmentId: string | null;
  @Field() name: string;
  @Field() lastMessage: string;
  @Field() lastMessageFromMe: boolean;
  @Field(() => GraphQLISODateTime) lastMessageAt: Date;
  @Field(() => Int) unreadCount: number;
}
