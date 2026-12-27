import { WalkingRoute } from '../../maps/services/walking.service';
import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';
import { EstimatedFareDetails } from './estimated-fare-details.dto';

@ObjectType()
export class BookingWalletQuoteDto {
  @Field(() => String) maximumVnd: string;
  @Field(() => String) availableVnd: string;
  @Field(() => String) reference: string;
}

@ObjectType()
export class BookingStopOptionDto {
  @Field(() => Int,{nullable:true}) pickupAccessSeconds?: number;
  @Field(() => Int,{nullable:true}) dropoffAccessSeconds?: number;
  @Field(() => ID) pickupStopId: string;
  @Field(() => ID) dropoffStopId: string;
  @Field(() => ID) pickupTripLegId: string;
  @Field(() => ID) dropoffTripLegId: string;
  @Field(() => String) pickupFraction: string;
  @Field(() => String) dropoffFraction: string;
  @Field(() => String) pickupMeetingLabel: string;
  @Field(() => String) dropoffMeetingLabel: string;
  @Field(() => Date) plannedPickupTime: Date;
  @Field(() => Date) plannedDropoffTime: Date;
  @Field(() => Int) availableSeatsOnSegment: number;
}

@ObjectType()
export class BookingPreviewDto {
  @Field(() => Int, {nullable:true}) meetingStopSuggestionLimit?: number;
  @Field(() => WalkingRoute, { nullable: true }) pickupWalk?: WalkingRoute;
  @Field(() => WalkingRoute, { nullable: true }) dropoffWalk?: WalkingRoute;
  @Field(() => [BookingStopOptionDto], { nullable: true })
  stopOptions?: BookingStopOptionDto[];
  @Field(() => Date, { nullable: true })
  pickupStopArrivalTime?: Date;
  @Field(() => ID, { nullable: true })
  pickupStopId?: string;
  @Field(() => ID, { nullable: true })
  dropoffStopId?: string;
  @Field(() => BookingWalletQuoteDto, { nullable: true })
  walletQuote?: BookingWalletQuoteDto | null;
  @Field(() => EstimatedFareDetails, { nullable: true }) estimatedFareDetails?: EstimatedFareDetails;
  @Field(() => Float, { nullable: true }) segmentDistanceMeters: number | null;
  @Field(() => String, { nullable: true }) segmentPolyline?: string | null;
  @Field(() => ID) tripId: string;
  @Field(() => String) pickupLabel: string;
  @Field(() => String) dropoffLabel: string;
  @Field(() => String, { nullable: true }) pickupMeetingLabel?: string | null;
  @Field(() => String, { nullable: true }) dropoffMeetingLabel?: string | null;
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

@ObjectType()
export class BookingStopChoicesDto {
  @Field(() => Int) meetingStopSuggestionLimit: number;
  @Field(() => [BookingStopOptionDto]) stopOptions: BookingStopOptionDto[];
}
