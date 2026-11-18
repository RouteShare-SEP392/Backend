import { Field, GraphQLISODateTime, ID, ObjectType } from '@nestjs/graphql';
import { BookingChatMessage } from './booking-chat-history.dto';

@ObjectType()
export class BookingIncidentReport {
  @Field(() => ID) id: string;
  @Field(() => ID) bookingId: string;
  @Field(() => ID) reporterId: string;
  @Field() description: string;
  @Field(() => GraphQLISODateTime) createdAt: Date;
}

@ObjectType()
export class BookingIncidentReportDetail extends BookingIncidentReport {
  @Field(() => [BookingChatMessage]) messages: BookingChatMessage[];
  @Field(() => [BookingChatMessage]) savedEvidence: BookingChatMessage[];
}
