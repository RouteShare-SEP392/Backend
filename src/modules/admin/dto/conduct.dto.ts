import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
import { TripStatus } from '../../trips/enums/trip-status.enum';

@ObjectType()
export class AdminConductRecord {
  @Field(() => ID) id: string;
  @Field(() => ID) driverId: string;
  @Field() driverName: string;
  @Field(() => ID) tripId: string;
  @Field() violationType: string;
  @Field() penaltyAction: string;
  @Field(() => Int) affectedPassengersCount: number;
  @Field({ nullable: true }) penaltyUntil?: Date;
  @Field() isForgiven: boolean;
  @Field({ nullable: true }) forgivenReason?: string;
  @Field() createdAt: Date;
}

@ObjectType()
export class AdminConductTripMatch {
  @Field(() => ID) tripId: string;
  @Field(() => TripStatus) status: TripStatus;
  @Field() departureTime: Date;
  @Field(() => String, { nullable: true }) origin: string | null;
  @Field(() => String, { nullable: true }) destination: string | null;
  @Field() driverName: string;
  @Field(() => ID, { nullable: true, description: 'Lượt đặt khớp từ khóa; trống khi khớp theo tài xế.' }) bookingId: string | null;
  @Field(() => String, { nullable: true }) bookingCode: string | null;
  @Field(() => String, { nullable: true }) passengerName: string | null;
}

@ObjectType()
export class AdminConductPage {
  @Field(() => [AdminConductRecord]) items: AdminConductRecord[];
  @Field(() => Int) total: number;
}
