import { Field, ID, Int, ObjectType } from "@nestjs/graphql";
@ObjectType()
export class TripChangeResult {
  @Field(() => ID) operationId: string;
  @Field(() => ID) tripId: string;
  @Field(() => Int) revision: number;
  @Field(() => ID, { nullable: true }) replacementTripId?: string;
}
