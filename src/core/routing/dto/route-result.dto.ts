import { Field, Float, Int, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class RoutePoint {
  @Field(() => Float)
  latitude: number;

  @Field(() => Float)
  longitude: number;
}

@ObjectType()
export class ComputedRoute {
  @Field(() => Int, { description: 'Tổng quãng đường (mét)' })
  distanceMeters: number;

  @Field(() => Int, { description: 'Thời gian dự kiến (giây)' })
  durationSeconds: number;

  @Field(() => [RoutePoint], { description: 'Polyline tuyến đường' })
  polyline: RoutePoint[];
}
