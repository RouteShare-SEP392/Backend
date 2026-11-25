import { Field, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PlaceResult } from '../maps/dto/place-result.dto';

@InputType()
export class AssistantTurnInput {
  @Field(() => ID) @IsUUID() conversationId!: string;
  @Field(() => ID) @IsUUID() messageId!: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(2000) text?: string;
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID() choiceId?: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) placeId?: string;
}

@ObjectType()
export class AssistantChatMessage {
  @Field(() => ID) id!: string;
  @Field() role!: string;
  @Field() text!: string;
}

@ObjectType()
export class AssistantTripMatch {
  @Field(() => ID) tripId!: string;
  @Field() plannedPickupTime!: string;
  @Field(() => Int) availableSeatsOnSegment!: number;
  @Field({ nullable: true }) estimatedTotalAmount?: string;
}

@ObjectType()
export class AssistantSearchCriteria {
  @Field({ nullable: true }) pickupText?: string;
  @Field({ nullable: true }) destinationText?: string;
  @Field({ nullable: true }) departureText?: string;
  @Field(() => Int, { nullable: true }) seatsNeeded?: number;
}

@ObjectType()
export class AssistantConversation {
  @Field(() => ID) id!: string;
  @Field(() => [AssistantChatMessage]) messages!: AssistantChatMessage[];
  @Field(() => ID, { nullable: true }) choiceId?: string;
  @Field(() => [PlaceResult], { nullable: true }) placeChoices?: PlaceResult[];
  @Field(() => ID, { nullable: true }) resultSetId?: string;
  @Field(() => [AssistantTripMatch], { nullable: true }) results?: AssistantTripMatch[];
  @Field(() => AssistantSearchCriteria, { nullable: true }) criteria?: AssistantSearchCriteria;
}

@ObjectType()
export class AssistantTurnResult {
  @Field() status!: string;
  @Field(() => AssistantConversation, { nullable: true }) conversation?: AssistantConversation;
  @Field(() => Int, { nullable: true }) retryAfter?: number;
  @Field({ nullable: true }) reply?: string;
}
