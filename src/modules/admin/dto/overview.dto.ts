import { Field, Float, Int, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class AdminOverviewPeriod {
  @Field(() => Int) newUsers: number;
  @Field(() => Int, { description: 'Chuyến đã tới giờ khởi hành trong kỳ, không tính bản nháp' }) trips: number;
  @Field(() => Int, { description: 'Chuyến hoàn thành trong số chuyến đã tới giờ' }) completedTrips: number;
  @Field(() => Int, { description: 'Chuyến bị hủy trong số chuyến đã tới giờ' }) cancelledTrips: number;
  @Field(() => Int, { description: 'Tài xế có chuyến hoàn thành trong kỳ' }) activeDrivers: number;
  @Field(() => Int, { description: 'Lượt đặt được gửi trong kỳ' }) bookings: number;
  @Field(() => Int, { description: 'Lượt đặt gửi trong kỳ đã được nhận' }) acceptedBookings: number;
  @Field(() => Int, { description: 'Lượt đặt gửi trong kỳ đã bị hủy' }) cancelledBookings: number;
  @Field(() => Float, { description: 'Tiền chuyến đã được xác nhận thu trong kỳ (VND)' }) passengerPaid: number;
  @Field(() => Int) supportCases: number;
  @Field(() => Int) reviews: number;
  @Field(() => Float, { nullable: true }) averageRating: number | null;
}

@ObjectType()
export class AdminOverviewDay {
  @Field() date: string;
  @Field(() => Int) newUsers: number;
  @Field(() => Int) completedTrips: number;
  @Field(() => Int) bookings: number;
  @Field(() => Float) passengerPaid: number;
}

@ObjectType()
export class AdminOverview {
  @Field(() => AdminOverviewPeriod) current: AdminOverviewPeriod;
  @Field(() => AdminOverviewPeriod, { description: 'Kỳ liền trước, tính tới cùng thời điểm' }) previous: AdminOverviewPeriod;
  @Field(() => Int) openSupportCases: number;
  @Field(() => [AdminOverviewDay]) daily: AdminOverviewDay[];
}
