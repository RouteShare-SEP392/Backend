import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
import { ComputedRoute } from './route-result.dto';
@ObjectType()
export class TripBaselineView {
  @Field(() => ID) baselineRouteId: string;
  @Field(() => String) expiresAt: string;
  @Field(() => ComputedRoute) route: ComputedRoute;
  @Field(() => Int) maxWaypointDistanceMeters: number;
  @Field(() => String) allowedAreaGeoJson: string;
}
