import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';
import { EstimatedFareDetails } from './estimated-fare-details.dto';

@ObjectType()
export class BookingPreviewDto {
  @Field(() => EstimatedFareDetails, { nullable: true }) estimatedFareDetails?: EstimatedFareDetails;
  @Field(() => Float, { nullable: true }) segmentDistanceMeters: number | null;
  @Field(() => String, { nullable: true }) segmentPolyline?: string | null;
  @Field(() => ID) tripId: string;
  @Field(() => String) pickupLabel: string;
  @Field(() => String) dropoffLabel: string;
  @Field(() => Float) requestedPickupLatitude: number;
  @Field(() => Float) requestedPickupLongitude: number;
  @Field(() => Float) requestedDropoffLatitude: number;
  @Field(() => Float) requestedDropoffLongitude: number;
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
  @Field(() => Int) protectedSeatsOnSegment:number;
  @Field(() => Int) availableSeatsOnSegment: number;
  @Field(() => Int) seatsBooked: number;
  @Field(() => String) estimatedTotalAmount: string;
  @Field(() => String) originalEstimatedTotalAmount: string;
  @Field(() => Int) repeatPassengerDiscountPercent: number;
}
