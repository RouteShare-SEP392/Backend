import { Field, Int, ObjectType } from "@nestjs/graphql";
import { ComputedTripRoute } from "../../maps/dto/route-result.dto";
@ObjectType()
export class ScheduledTripStop {
  @Field(() => Int) sequenceOrder: number;
  @Field(() => Date) plannedArrivalTime: Date;
  @Field(() => Date) plannedDepartureTime: Date;
}
@ObjectType()
export class TripRoutePreview extends ComputedTripRoute {
  @Field(() => [ScheduledTripStop]) stops: ScheduledTripStop[];
  @Field(() => Int) maxStopWaitMinutes: number;
  @Field(() => Date) estimatedArrivalTime: Date;
  @Field(() => Int) totalDurationMinutes: number;
}
