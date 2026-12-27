import { Field, ID, InputType, Int } from '@nestjs/graphql';
import { Type } from 'class-transformer';
import { IsDate, IsInt, IsString, IsUUID, Matches, Max, Min, ValidateIf, ValidateNested } from 'class-validator';
import { LatLngInput } from '../../maps/dto/lat-lng.input';

@InputType()
export class CreateBookingInput {
  @Field(() => String, { nullable: true })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Matches(/^[a-f0-9]{64}$/)
  walletQuoteReference?: string | null;
  @Field(() => ID) @IsUUID() clientRequestId: string;
  @Field(() => ID) @IsUUID() tripId: string;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, value) => value != null)
  @IsInt()
  @Min(0)
  acceptedEstimatedTotalVnd?: number;
  @Field(() => Date) @IsDate() @Type(() => Date) acceptedPickupTime: Date;
  @Field(() => LatLngInput) @ValidateNested() @Type(() => LatLngInput) pickup: LatLngInput;
  @Field(() => String) @IsString() pickupLabel: string;
  @Field(() => ID) @IsUUID() pickupTripLegId: string;
  @Field(() => String) @IsString() pickupFraction: string;
  @Field(() => LatLngInput) @ValidateNested() @Type(() => LatLngInput) dropoff: LatLngInput;
  @Field(() => String) @IsString() dropoffLabel: string;
  @Field(() => ID) @IsUUID() dropoffTripLegId: string;
  @Field(() => String) @IsString() dropoffFraction: string;
  @Field(() => Int) @IsInt() @Min(1) @Max(4) seatsBooked: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(100)
  acceptedRepeatPassengerDiscountPercent?: number;
  @Field(() => Int, { nullable: true })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  acceptedPickupSurchargeVnd?: number;
}
