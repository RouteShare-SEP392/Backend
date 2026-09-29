import { Field, Float, ObjectType } from '@nestjs/graphql';
import { Trip } from '../entities/trip.entity';

@ObjectType()
export class TripSearchMatch {
  @Field(() => Trip, { description: 'Chuyến đi PUBLISHED khớp tiêu chí tìm kiếm' })
  trip: Trip;

  @Field(() => Float, { description: 'Khoảng cách (km) từ điểm đón hành khách đến điểm xuất phát chuyến' })
  nearestPickupDistanceKm: number;

  @Field(() => Float, {
    description: 'Khoảng cách (km) từ điểm đến hành khách đến điểm kết thúc chuyến',
  })
  nearestDropoffDistanceKm: number;

  @Field(() => String, { description: 'Tên/địa chỉ điểm đón gần hành khách nhất trên chuyến' })
  nearestPickupLabel: string;

  @Field(() => Boolean, {
    description: 'Chuyến khớp tốt nhất (gần giờ + gần điểm đón/đến)',
  })
  isBestMatch: boolean;
}
