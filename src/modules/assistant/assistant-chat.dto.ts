import { BookingPointPolicy } from '../trips/enums/booking-point-policy.enum';
import { Field, Float, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { TripStopInput } from '../trips/dto/trip-stop.input';
import { PlaceResult } from '../maps/dto/place-result.dto';
import { BookingStatus } from '../bookings/enums/booking-status.enum';
import { EstimatedFareDetails } from '../bookings/dto/estimated-fare-details.dto';
import { ComputedTripRoute, RoutePoint as ComputedRoutePoint } from '../maps/dto/route-result.dto';
import { ScheduledTripStop } from '../trips/dto/trip-route-preview.dto';
import { LuggageCapacity } from '../trips/enums/luggage-capacity.enum';

const bookingActions = ['VIEW_UPCOMING', 'VIEW_HISTORY', 'ACCEPT_BOOKING_READ', 'DISMISS_BOOKING_READ', 'NEXT_BOOKINGS'] as const;
export type AssistantBookingAction = typeof bookingActions[number];

@InputType()
export class AssistantTurnInput {
  @Field(() => TripStopInput, { nullable: true })
  @IsOptional() @ValidateNested() @Type(() => TripStopInput)
  publicationStop?: TripStopInput;
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID()
  publicationPreviewId?: string;
  @Field(() => ID) @IsUUID() conversationId!: string;
  @Field(() => ID) @IsUUID() messageId!: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(2000) text?: string;
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID() choiceId?: string;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(500) placeId?: string;
  @Field(() => String, { nullable: true }) @IsOptional() @IsIn(bookingActions) action?: AssistantBookingAction;
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID() actionId?: string;
}

@ObjectType()
export class AssistantChatMessage {
  @Field(() => ID) id!: string;
  @Field() role!: string;
  @Field() text!: string;
}

@ObjectType()
export class AssistantTripMatch {
  @Field(() => ID, { nullable: true }) pickupTripLegId?: string;
  @Field(() => String, { nullable: true }) pickupFraction?: string;
  @Field(() => ID, { nullable: true }) dropoffTripLegId?: string;
  @Field(() => String, { nullable: true }) dropoffFraction?: string;
  @Field(() => EstimatedFareDetails, { nullable: true }) estimatedFareDetails?: EstimatedFareDetails;
  @Field(() => Int, { nullable: true }) repeatPassengerDiscountPercent?: number;
  @Field(() => ID) tripId!: string;
  @Field() plannedPickupTime!: string;
  @Field(() => Int) availableSeatsOnSegment!: number;
  @Field({ nullable: true }) estimatedTotalAmount?: string;
  @Field(() => String, { nullable: true }) plannedDropoffTime?: string;
  @Field(() => String, { nullable: true }) nearestPickupLabel?: string;
  @Field(() => String, { nullable: true }) driverName?: string;
  @Field(() => Float, { nullable: true }) driverRating?: number;
  @Field(() => Int, { nullable: true }) driverCompletedTrips?: number;
  @Field(() => String, { nullable: true }) vehicleModel?: string;
  @Field(() => String, { nullable: true }) vehicleType?: string;
  @Field(() => Float, { nullable: true }) nearestPickupDistanceKm?: number;
  @Field(() => [String], { nullable: true }) routeStops?: string[];
}

@ObjectType()
class AssistantRoutePoint {
  @Field() label!: string;
  @Field({ nullable: true }) detail?: string;
  @Field(() => Float) latitude!: number;
  @Field(() => Float) longitude!: number;
}

@ObjectType()
export class AssistantSearchCriteria {
  @Field({ nullable: true }) pickupText?: string;
  @Field({ nullable: true }) destinationText?: string;
  @Field(() => AssistantRoutePoint, { nullable: true }) pickup?: AssistantRoutePoint;
  @Field(() => AssistantRoutePoint, { nullable: true }) destination?: AssistantRoutePoint;
  @Field({ nullable: true }) departureText?: string;
  @Field(() => Int, { nullable: true }) seatsNeeded?: number;
}

@ObjectType()
class AssistantBookingReadPrompt {
  @Field(() => ID) id!: string;
  @Field() scope!: string;
}

@ObjectType()
class AssistantBookingCardView {
  @Field(() => ID) bookingId!: string;
  @Field() pickupLabel!: string;
  @Field() dropoffLabel!: string;
  @Field() plannedPickupTime!: string;
  @Field(() => BookingStatus) status!: BookingStatus;
  @Field(() => Int) seatsBooked!: number;
  @Field() isRecurringTrip!: boolean;
}

@ObjectType()
class AssistantRecurringCardView {
  @Field(() => ID) id!: string;
  @Field() pickupLabel!: string;
  @Field() dropoffLabel!: string;
  @Field() schedule!: string;
  @Field() statusLabel!: string;
  @Field() approved!: boolean;
  @Field() upcoming!: string;
}

@ObjectType()
class AssistantDriverTripCardView {
  @Field(() => ID) tripId!: string;
  @Field() originLabel!: string;
  @Field() destinationLabel!: string;
  @Field() departureTime!: string;
  @Field(() => Int) seatsOffered!: number;
  @Field({ nullable: true }) status?: string;
  @Field() isRecurringTrip!: boolean;
}

@ObjectType()
class AssistantBookingReadPage {
  @Field() scope!: string;
  @Field(() => [AssistantBookingCardView]) items!: AssistantBookingCardView[];
  @Field(() => [AssistantDriverTripCardView], { nullable: true }) driverItems?: AssistantDriverTripCardView[];
  @Field(() => [AssistantRecurringCardView], { nullable: true }) recurringItems?: AssistantRecurringCardView[];
  @Field(() => ID, { nullable: true }) nextId?: string;
}

@ObjectType()
class AssistantPublicationStop extends ComputedRoutePoint {
  @Field() label!: string;
}

@ObjectType()
export class AssistantPublicationPreview {
  @Field(() => [AssistantPublicationStop], { nullable: true }) waypoints?: AssistantPublicationStop[];
  @Field(() => ID) id!: string;
  @Field(() => ComputedTripRoute) route!: ComputedTripRoute;
  @Field(() => Date) departureTime!: Date;
  @Field(() => Date) estimatedArrivalTime!: Date;
  @Field(() => [ScheduledTripStop]) stops!: ScheduledTripStop[];
  @Field() origin!: string;
  @Field() destination!: string;
  @Field(() => ComputedRoutePoint) originPoint!: ComputedRoutePoint;
  @Field(() => ComputedRoutePoint) destinationPoint!: ComputedRoutePoint;
  @Field(() => String, { nullable: true }) notes?: string;
  @Field(() => LuggageCapacity) luggage!: LuggageCapacity;
  @Field() vehicle!: string;
  @Field(() => ID, { nullable: true }) vehicleId?: string;
  @Field(() => Int) seats!: number;
  @Field(() => Float) costPerKm!: number;
  @Field(() => BookingPointPolicy) bookingPointPolicy!: BookingPointPolicy;
  @Field(() => Boolean) instantBooking!: boolean;
}

@ObjectType()
export class AssistantConversation {
  @Field(() => AssistantPublicationPreview, { nullable: true }) publicationPreview?: AssistantPublicationPreview;
  @Field(() => String, { nullable: true }) destination?: string;
  @Field(() => Boolean, { nullable: true }) chooseTripRole?: boolean;
  @Field(() => ID) id!: string;
  @Field(() => [AssistantChatMessage]) messages!: AssistantChatMessage[];
  @Field(() => ID, { nullable: true }) choiceId?: string;
  @Field(() => [PlaceResult], { nullable: true }) placeChoices?: PlaceResult[];
  @Field(() => ID, { nullable: true }) resultSetId?: string;
  @Field(() => [AssistantTripMatch], { nullable: true }) results?: AssistantTripMatch[];
  @Field(() => AssistantSearchCriteria, { nullable: true }) criteria?: AssistantSearchCriteria;
  @Field(() => AssistantBookingReadPrompt, { nullable: true }) bookingReadPrompt?: AssistantBookingReadPrompt;
  @Field(() => AssistantBookingReadPage, { nullable: true }) bookingReadPage?: AssistantBookingReadPage;
  @Field(() => Boolean) awaitingSearchAnswer!: boolean;
}

@ObjectType()
export class AssistantTurnResult {
  @Field() status!: string;
  @Field(() => AssistantConversation, { nullable: true }) conversation?: AssistantConversation;
  @Field(() => Int, { nullable: true }) retryAfter?: number;
  @Field({ nullable: true }) reply?: string;
}
