import { Field, ID, InputType, Int } from '@nestjs/graphql';
import { Type } from 'class-transformer';
import { IsInt, IsString, IsUUID, Max, Min, ValidateNested } from 'class-validator';
import { LatLngInput } from '../../maps/dto/lat-lng.input';

@InputType()
export class BookingPreviewInput {
  @Field(() => ID) @IsUUID() tripId: string;
  @Field(() => LatLngInput) @ValidateNested() @Type(() => LatLngInput) pickup: LatLngInput;
  @Field(() => String) @IsString() pickupLabel: string;
  @Field(() => LatLngInput) @ValidateNested() @Type(() => LatLngInput) dropoff: LatLngInput;
  @Field(() => String) @IsString() dropoffLabel: string;
  @Field(() => Int) @IsInt() @Min(1) @Max(4) seatsBooked: number;
}
