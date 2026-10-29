import { Field, Float, Int, ObjectType } from "@nestjs/graphql";
@ObjectType()
export class AppSettings {
  @Field(() => Float) minCostPerKm: number;
  @Field(() => Float) maxCostPerKm: number;
  @Field(() => Int) defaultSearchRadiusMeters: number;
  @Field(() => Int) maxSearchRadiusMeters: number;
  @Field(() => Int) minDepartureLeadMinutes: number;
  @Field(() => Int) maxWaypointDistanceMeters: number;
  @Field(() => Int) maxStopWaitMinutes: number;
}
