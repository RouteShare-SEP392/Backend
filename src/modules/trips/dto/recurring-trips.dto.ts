import { Field, ID, Int, ObjectType, registerEnumType } from "@nestjs/graphql";
import { PublicationMode } from '../recurring-work.types';
registerEnumType(PublicationMode,{name:'RecurringPublicationMode'});
@ObjectType()
export class RecurringSchedulePoint {
  @Field(() => Int) sequenceOrder: number;
  @Field() stopName: string;
  @Field(() => String, { nullable: true }) stopAddress?: string;
  @Field(() => Date, { nullable: true }) plannedArrivalTime?: Date;
  @Field(() => Date, { nullable: true }) plannedDepartureTime?: Date;
}

@ObjectType()
export class RecurringTemplateView {
  @Field(() => [RecurringSchedulePoint], { nullable: true }) schedulePoints?: RecurringSchedulePoint[];
  @Field(() => [String], { nullable: true }) restStopNames?: string[];
  @Field(() => Int, { nullable: true }) estimatedDurationMinutes?: number;
  @Field(() => Int, { nullable: true }) approvedEnrollmentCount?: number;
  @Field(() => Int, { nullable: true }) pendingEnrollmentCount?: number;
  @Field(() => ID) id: string;
  @Field(() => Int) version: number;
  @Field(() => [Int]) weekdays: number[];
  @Field() localTime: string;
  @Field() originName: string;
  @Field() destinationName: string;
  @Field(() => String, { nullable: true }) originAddress?: string;
  @Field(() => String, { nullable: true }) destinationAddress?: string;
  @Field(()=>PublicationMode,{nullable:true}) publicationMode?:PublicationMode;
  @Field(()=>Date,{nullable:true}) nextCheckAt?:Date;
  @Field(()=>Date,{nullable:true}) automationAuthorizedAt?:Date;
}
@ObjectType()
export class RecurringDateView {
  @Field() localDate: string;
  @Field(() => Date) departureTime: Date;
  @Field() state: string;
  @Field({ nullable: true }) reason?: string;
  @Field(() => String, { nullable: true }) reasonCode?: string;
  @Field(() => ID, { nullable: true }) tripId?: string;
}
@ObjectType()
export class RecurringBatchPreview {
  @Field(() => RecurringTemplateView) template: RecurringTemplateView;
  @Field() windowStart: string;
  @Field() windowEnd: string;
  @Field(() => [RecurringDateView]) dates: RecurringDateView[];
}
@ObjectType()
export class RecurringBatchResult {
  @Field(() => ID) batchId: string;
  @Field() state: string;
  @Field(() => [ID]) tripIds: string[];
  @Field(() => [RecurringDateView]) outcomes: RecurringDateView[];
}
