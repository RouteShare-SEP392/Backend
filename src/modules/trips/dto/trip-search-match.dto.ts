import { WalkingRoute } from '../../maps/services/walking.service';
import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';
import { Trip } from '../entities/trip.entity';
import { EstimatedFareDetails } from '../../bookings/dto/estimated-fare-details.dto';

@ObjectType()
export class TripSearchOption {
  @Field(() => String, { nullable: true }) segmentPolyline?: Promise<string | null>;
  @Field(() => ID, { nullable: true }) pickupStopId?: string;
  @Field(() => ID, { nullable: true }) dropoffStopId?: string;
  @Field(() => String, { nullable: true }) nearestDropoffLabel?: string;
  @Field(() => Boolean, { nullable: true }) hasStopChoices?: boolean;
  @Field(() => WalkingRoute, { nullable: true }) pickupWalk?: WalkingRoute;
  @Field(() => WalkingRoute, { nullable: true }) dropoffWalk?: WalkingRoute;
  @Field(() => EstimatedFareDetails, { nullable: true })
  estimatedFareDetails?: EstimatedFareDetails;
  @Field(() => String, { nullable: true }) originalEstimatedTotalAmount?: string;
  @Field(() => String, { nullable: true }) estimatedTotalAmount?: string;
  @Field(() => Int, { nullable: true }) repeatPassengerDiscountPercent?: number;
  @Field(() => Int) protectedSeatsOnSegment: number;
  @Field(() => Float, {
    description: 'Khoảng cách (km) từ điểm đón hành khách đến vị trí đón trên tuyến',
  })
  nearestPickupDistanceKm: number;

  @Field(() => Float, {
    description: 'Khoảng cách (km) từ điểm đến hành khách đến vị trí trả trên tuyến',
  })
  nearestDropoffDistanceKm: number;

  @Field(() => String, { description: 'Nhãn vị trí đón trên tuyến' })
  nearestPickupLabel: string;

  @Field(() => Boolean, {
    description: 'Chuyến khớp tốt nhất (gần giờ + gần điểm đón/đến)',
  })
  isBestMatch: boolean;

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
  @Field(() => Int, { description: 'Số ghế còn trống nhỏ nhất trên toàn quãng đón–trả này' })
  availableSeatsOnSegment: number;
}

@ObjectType()
export class TripSearchMatch extends TripSearchOption {
  @Field(() => Trip, { description: 'Chuyến đi PUBLISHED khớp tiêu chí tìm kiếm' })
  trip: Trip;

  @Field(() => [TripSearchOption], { nullable: true }) suggestedOptions?: TripSearchOption[];
  @Field(() => Int, { nullable: true }) meetingStopSuggestionLimit?: number;
  @Field(() => Boolean, { nullable: true }) hasMoreStopChoices?: boolean;
}
