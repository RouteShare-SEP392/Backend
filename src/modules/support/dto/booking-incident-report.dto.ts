import { Field, GraphQLISODateTime, ID, ObjectType } from "@nestjs/graphql";
import { BookingChatMessage } from "../../chat/dto/booking-chat-history.dto";

@ObjectType()
export class BookingIncidentReport {
  @Field(() => ID) id: string;
  @Field(() => ID, { nullable: true }) bookingId: string | null;
  @Field(() => ID, { nullable: true }) enrollmentId: string | null;
  @Field(() => ID) reporterId: string;
  @Field() description: string;
  @Field(() => GraphQLISODateTime) createdAt: Date;
}

@ObjectType()
export class AdminIncidentReport extends BookingIncidentReport {
  @Field(() => ID, {nullable:true}) assignedAdminId: string | null;
  @Field(() => GraphQLISODateTime, {nullable:true}) claimedAt: Date | null;
  @Field(() => GraphQLISODateTime, {nullable:true}) resolvedAt: Date | null;
}

@ObjectType()
export class BookingIncidentReportDetail extends AdminIncidentReport {
  @Field(() => String, {nullable:true}) response: string | null;
  @Field(() => String, {nullable:true}) internalNote: string | null;
  @Field(() => [BookingChatMessage]) messages: BookingChatMessage[];
  @Field(() => [BookingChatMessage]) savedEvidence: BookingChatMessage[];
}
