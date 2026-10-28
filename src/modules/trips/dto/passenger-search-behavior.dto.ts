import { Field, Float, Int, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class PassengerSearchBehaviorProfile {
  @Field(() => Int, { description: 'Số chuyến thực tế dùng để học (≤ giới hạn admin)' })
  sampleCount: number;

  @Field(() => Int, { description: 'Giới hạn admin đang áp dụng' })
  historyLimit: number;

  @Field(() => Boolean, { description: 'Cá nhân hóa tìm xe đang bật trên hệ thống' })
  enabled: boolean;

  @Field(() => Float)
  centroidPickupLat: number;

  @Field(() => Float)
  centroidPickupLng: number;

  @Field(() => Float)
  centroidDropoffLat: number;

  @Field(() => Float)
  centroidDropoffLng: number;

  @Field(() => Int)
  medianSeats: number;

  @Field(() => Int, { description: 'Giờ đón hay dùng (UTC+7)' })
  medianPickupHourVn: number;
}
