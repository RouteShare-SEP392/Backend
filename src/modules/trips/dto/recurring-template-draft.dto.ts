import { BookingPointPolicy } from "../enums/booking-point-policy.enum";
import { Field, Float, ID, Int, ObjectType, OmitType } from "@nestjs/graphql";
import { LuggageCapacity } from "../enums/luggage-capacity.enum";
import { RecurringTemplateView } from "./recurring-trips.dto";

@ObjectType()
export class RecurringStopDraftView {
  @Field(() => Boolean, { nullable: true }) allowsPickup?: boolean;
  @Field(() => Boolean, { nullable: true }) allowsDropoff?: boolean;
  @Field() stopName: string;
  @Field() stopAddress: string;
  @Field(() => Float) latitude: number;
  @Field(() => Float) longitude: number;
  @Field(() => Date, { nullable: true }) plannedDepartureTime?: Date;
}

@ObjectType()
export class RecurringTripDraftView {
  @Field(() => ID) vehicleId: string;
  @Field(() => Date) departureTime: Date;
  @Field(() => Int) totalSeatsOffered: number;
  @Field(() => Float) costPerKm: number;
  @Field(() => LuggageCapacity, { nullable: true })
  luggageAllowed?: LuggageCapacity;
  @Field(() => BookingPointPolicy, { nullable: true }) bookingPointPolicy?: BookingPointPolicy;
  @Field() isInstantBooking: boolean;
  @Field({ nullable: true }) driverNotes?: string;
  @Field(() => RecurringStopDraftView) origin: RecurringStopDraftView;
  @Field(() => RecurringStopDraftView) destination: RecurringStopDraftView;
  @Field(() => [RecurringStopDraftView]) waypoints: RecurringStopDraftView[];
}

@ObjectType()
export class RecurringTemplateDraftView {
  @Field(() => RecurringTemplateView) template: RecurringTemplateView;
  @Field(() => RecurringTripDraftView) trip: RecurringTripDraftView;
}

@ObjectType()
export class RecurringTemplateRevisionView extends OmitType(RecurringTemplateView, ["schedulePoints"] as const) {
  @Field(() => RecurringTripDraftView) trip: RecurringTripDraftView;
  @Field() routePolyline: string;
  @Field(() => Int) maxStopWaitMinutes: number;
  @Field(() => Int) maxWaypointDistanceMeters: number;
}
