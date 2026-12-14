import { Int, Field, Float, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class EstimatedFareDetails {
  @Field(() => Float, { nullable: true }) distanceMeters?: number;
  @Field(() => String, { nullable: true }) costPerKm?: string;
  @Field(() => String, { nullable: true }) platformFeePercent?: string;
  @Field() baseAmount: string;
  @Field() platformFee: string;
  @Field(() => Int, { nullable: true }) pickupSurchargeVnd?: number;
  @Field() discountAmount: string;
  @Field() roundingAdjustment: string;
}
