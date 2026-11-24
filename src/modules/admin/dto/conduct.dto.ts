import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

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
export class AdminConductPage {
  @Field(() => [AdminConductRecord]) items: AdminConductRecord[];
  @Field(() => Int) total: number;
}
