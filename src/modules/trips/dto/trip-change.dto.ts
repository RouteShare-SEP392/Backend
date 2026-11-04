import { Field, ID, Int, ObjectType } from "@nestjs/graphql";
@ObjectType()
export class TripChangeResult {
  @Field(() => ID) operationId: string;
  @Field(() => ID) tripId: string;
  @Field(() => Int) revision: number;
  @Field(() => ID, { nullable: true }) replacementTripId?: string;
}
@ObjectType()
export class TripChangePreview {
  @Field(() => ID) tripId: string;
  @Field(() => Int) revision: number;
  @Field(() => Date) originalDepartureTime: Date;
  @Field(() => Date) previousDepartureTime: Date;
  @Field(() => Date) proposedDepartureTime: Date;
  @Field(() => Int) toleranceMinutes: number;
  @Field(() => Int) pendingCount: number;
  @Field(() => Int) confirmedCount: number;
  @Field() requiresReplacement: boolean;
  @Field() reasonCode: string;
  @Field() previewFingerprint: string;
}
