import { Field, ID, InputType, Int } from '@nestjs/graphql';
import { Type } from 'class-transformer';
import { IsDate, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, Min, ValidateNested } from 'class-validator';
import { LatLngInput } from '../../maps/dto/lat-lng.input';

@InputType()
export class BookingSearchPassageInput {
  @Field(() => ID) @IsUUID() pickupTripLegId: string;
  @Field() @Matches(/^(?:0(?:\.\d{1,9})?|1(?:\.0{1,9})?)$/) pickupFraction: string;
  @Field(() => ID) @IsUUID() dropoffTripLegId: string;
  @Field() @Matches(/^(?:0(?:\.\d{1,9})?|1(?:\.0{1,9})?)$/) dropoffFraction: string;
}

@InputType()
export class BookingPreviewInput {
  @Field(() => LatLngInput, { nullable: true }) @IsOptional() @ValidateNested() @Type(() => LatLngInput)
  selectedPickup?: LatLngInput;
  @Field(() => LatLngInput, { nullable: true }) @IsOptional() @ValidateNested() @Type(() => LatLngInput)
  selectedDropoff?: LatLngInput;
  @Field(() => Date,{nullable:true}) @IsOptional() @IsDate() requestedAt?: Date;
  @Field(() => Boolean,{nullable:true}) @IsOptional() @IsBoolean() expandedSearch?: boolean;
  @Field(() => BookingSearchPassageInput, { nullable: true })
  @IsOptional() @ValidateNested() @Type(() => BookingSearchPassageInput)
  searchPassage?: BookingSearchPassageInput;
  @Field(() => ID) @IsUUID() tripId: string;
  @Field(() => LatLngInput) @ValidateNested() @Type(() => LatLngInput) pickup: LatLngInput;
  @Field(() => String) @IsString() pickupLabel: string;
  @Field(() => LatLngInput) @ValidateNested() @Type(() => LatLngInput) dropoff: LatLngInput;
  @Field(() => String) @IsString() dropoffLabel: string;
  @Field(() => Int) @IsInt() @Min(1) @Max(4) seatsBooked: number;
}
