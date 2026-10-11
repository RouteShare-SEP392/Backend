import { Field, Float, Int, ObjectType } from "@nestjs/graphql";

@ObjectType()
export class RoutePoint {
  @Field(() => Float)
  latitude: number;

  @Field(() => Float)
  longitude: number;
}

@ObjectType()
export class ComputedRoute {
  @Field(() => Int, { description: "Tổng quãng đường (mét)" })
  distanceMeters: number;

  @Field(() => Float, { description: "Tổng quãng đường (km)" })
  distanceKm: number;

  @Field(() => Int, { description: "Thời gian dự kiến (giây)" })
  durationSeconds: number;

  @Field(() => Int, { description: "Thời gian dự kiến (phút)" })
  durationMinutes: number;

  @Field(() => String, { description: "Chuỗi polyline mã hoá tọa độ lộ trình" })
  polyline: string;

  @Field(() => [RoutePoint], {
    nullable: true,
    description: "Danh sách tọa độ các điểm trên tuyến đường",
  })
  points?: RoutePoint[];
}

@ObjectType()
export class RouteLegData {
  @Field(() => Int) sequenceOrder: number;
  @Field(() => Int) distanceMeters: number;
  @Field(() => Int) durationSeconds: number;
  @Field(() => String) polyline: string;
  @Field(() => [RoutePoint]) points: RoutePoint[];
}
@ObjectType()
export class ComputedTripRoute extends ComputedRoute {
  @Field(() => [RouteLegData]) legs: RouteLegData[];
  @Field(() => [RoutePoint]) points: RoutePoint[];
}
