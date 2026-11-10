import { Field, ID, InputType, Int, ObjectType } from "@nestjs/graphql";
import { IsInt, IsOptional, IsString, IsUUID, Max, Min } from "class-validator";
import { RecurringDateView } from "./recurring-trips.dto";
import { RecurringTemplateRevisionView } from "./recurring-template-draft.dto";
@InputType()
export class TripAuditFilter {
  @Field(() => ID, { nullable: true })
  @IsOptional()
  @IsUUID("4")
  tripId?: string;
  @Field(() => ID, { nullable: true })
  @IsOptional()
  @IsUUID("4")
  driverId?: string;
  @Field(() => ID, { nullable: true })
  @IsOptional()
  @IsUUID("4")
  templateId?: string;
  @Field(() => Int, { nullable: true, defaultValue: 20 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  first?: number;
  @Field({ nullable: true }) @IsOptional() @IsString() after?: string;
}
@ObjectType()
export class TripChangeAudit {
  @Field(() => ID) id: string;
  @Field(() => ID) tripId: string;
  @Field(() => ID) actorId: string;
  @Field() actorName: string;
  @Field(() => Date) createdAt: Date;
  @Field() reasonCode: string;
  @Field({ nullable: true }) explanation?: string;
  @Field(() => Date) previousDepartureTime: Date;
  @Field(() => Date) currentDepartureTime: Date;
  @Field(() => Date) originalDepartureTime: Date;
  @Field(() => Int, { nullable: true }) toleranceMinutes?: number;
  @Field(() => Int) revision: number;
  @Field(() => Int) affectedBookings: number;
  @Field(() => Int) confirmedBookings: number;
  @Field(() => ID, { nullable: true }) replacementTripId?: string;
  @Field(() => ID, { nullable: true }) templateId?: string;
  @Field({ nullable: true }) localDate?: string;
  @Field(() => Int) inboxCount: number;
  @Field(() => Int) providerAcceptedCount: number;
  @Field(() => Int) pushFailedCount: number;
}
@ObjectType()
export class TripChangeAuditPage {
  @Field(() => [TripChangeAudit]) items: TripChangeAudit[];
  @Field() hasNextPage: boolean;
  @Field({ nullable: true }) endCursor?: string;
}
@ObjectType()
export class RecurringBatchAudit {
  @Field(() => ID) id: string;
  @Field(() => ID) templateId: string;
  @Field(() => ID) ownerId: string;
  @Field() ownerName: string;
  @Field(() => Date) createdAt: Date;
  @Field() state: string;
  @Field(() => [RecurringDateView]) outcomes: RecurringDateView[];
  @Field(() => [ID]) tripIds: string[];
}
@ObjectType()
export class RecurringBatchAuditPage {
  @Field(() => [RecurringBatchAudit]) items: RecurringBatchAudit[];
  @Field() hasNextPage: boolean;
  @Field({ nullable: true }) endCursor?: string;
}
@ObjectType()
export class TripChangePolicy {
  @Field(() => Int) tripScheduleChangeToleranceMinutes: number;
}

@ObjectType()
export class RecurringTemplateAudit {
  @Field(() => ID) id: string;
  @Field(() => ID) ownerId: string;
  @Field() ownerName: string;
  @Field(() => Date) createdAt: Date;
  @Field(() => Int) version: number;
  @Field(() => [Int]) weekdays: number[];
  @Field() localTime: string;
  @Field() originName: string;
  @Field() destinationName: string;
  @Field(() => Int) occurrenceCount: number;
}
@ObjectType()
export class RecurringTemplateAuditPage {
  @Field(() => [RecurringTemplateAudit]) items: RecurringTemplateAudit[];
  @Field() hasNextPage: boolean;
  @Field({ nullable: true }) endCursor?: string;
}

@ObjectType()
export class RecurringTemplateChangeAudit {
  @Field(() => ID) id: string;
  @Field(() => ID) templateId: string;
  @Field(() => ID) ownerId: string;
  @Field() ownerName: string;
  @Field(() => Date) createdAt: Date;
  @Field() operation: string;
  @Field(() => RecurringTemplateRevisionView, { nullable: true })
  before?: RecurringTemplateRevisionView;
  @Field(() => RecurringTemplateRevisionView)
  after: RecurringTemplateRevisionView;
}

@ObjectType()
export class RecurringTemplateChangeAuditPage {
  @Field(() => [RecurringTemplateChangeAudit])
  items: RecurringTemplateChangeAudit[];
  @Field() hasNextPage: boolean;
  @Field({ nullable: true }) endCursor?: string;
}
