import { Field, ID, Int, ObjectType } from "@nestjs/graphql";
@ObjectType()
export class RecurringTemplateView {
  @Field(() => ID) id: string;
  @Field(() => Int) version: number;
  @Field(() => [Int]) weekdays: number[];
  @Field() localTime: string;
  @Field() originName: string;
  @Field() destinationName: string;
}
@ObjectType()
export class RecurringDateView {
  @Field() localDate: string;
  @Field(() => Date) departureTime: Date;
  @Field() state: string;
  @Field({ nullable: true }) reason?: string;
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
