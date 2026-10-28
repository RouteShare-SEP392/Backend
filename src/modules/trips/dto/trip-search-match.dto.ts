import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';
import { Trip } from '../entities/trip.entity';

@ObjectType()
export class TripSearchMatch {
  @Field(() => Trip, { description: 'Chuyến đi PUBLISHED khớp tiêu chí tìm kiếm' })
  trip: Trip;

  @Field(() => Float, { description: 'Khoảng cách (km) từ điểm đón hành khách đến vị trí đón trên tuyến' })
  nearestPickupDistanceKm: number;

  @Field(() => Float, {
    description: 'Khoảng cách (km) từ điểm đến hành khách đến vị trí trả trên tuyến',
  })
  nearestDropoffDistanceKm: number;

  @Field(() => String, { description: 'Nhãn vị trí đón trên tuyến' })
  nearestPickupLabel: string;

  @Field(() => Boolean, {
    description: 'Chuyến khớp tốt nhất (gần giờ + gần điểm đón/đến)',
  })
  isBestMatch: boolean;

  @Field(() => ID) pickupTripLegId: string;
  @Field(() => String) pickupFraction: string;
  @Field(() => Float) pickupLatitude: number;
  @Field(() => Float) pickupLongitude: number;
  @Field(() => Date) plannedPickupTime: Date;
  @Field(() => ID) dropoffTripLegId: string;
  @Field(() => String) dropoffFraction: string;
  @Field(() => Float) dropoffLatitude: number;
  @Field(() => Float) dropoffLongitude: number;
  @Field(() => Date) plannedDropoffTime: Date;
  @Field(() => Int, { description: 'Số ghế còn trống nhỏ nhất trên toàn quãng đón–trả này' }) availableSeatsOnSegment: number;

  @Field(() => Float, {
    nullable: true,
    description: 'Điểm khớp thói quen (cao hơn = phù hợp lịch sử đi lại); null khi tắt hoặc chưa đăng nhập',
  })
  behaviorPersonalizationScore?: number | null;

  @Field(() => Boolean, {
    description: 'Gợi ý nổi bật theo hành vi 20 chuyến gần nhất (khi bật cá nhân hóa)',
  })
  isBehaviorRecommended: boolean;
}
