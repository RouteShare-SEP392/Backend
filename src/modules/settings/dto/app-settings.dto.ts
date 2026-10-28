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
  @Field(() => Int, {
    description: '1 = bật gợi ý/xếp hạng tìm chuyến theo hành vi (0 = tắt)',
  })
  behaviorSearchEnabled: number;
  @Field(() => Int, { description: 'Số chuyến/booking gần nhất để học (1–20)' })
  behaviorSearchHistoryLimit: number;
}
