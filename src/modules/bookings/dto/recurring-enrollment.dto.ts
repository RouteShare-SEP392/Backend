import { Field, Float, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import { EnrollmentMode, EnrollmentStatus } from '../recurring/recurring-enrollment.types';
registerEnumType(EnrollmentMode,{name:'RecurringEnrollmentMode'});
registerEnumType(EnrollmentStatus,{name:'RecurringEnrollmentStatus'});

@ObjectType()
export class RecurringPointView {
  @Field(()=>Float) latitude:number;
  @Field(()=>Float) longitude:number;
}
@ObjectType()
export class RecurringScopeView {
  @Field(()=>[Int]) weekdays:number[];
  @Field(()=>Int) seatsBooked:number;
  @Field(()=>RecurringPointView) pickup:RecurringPointView;
  @Field(()=>RecurringPointView) dropoff:RecurringPointView;
  @Field() pickupLabel:string;
  @Field() dropoffLabel:string;
  @Field() pickupWindowStart:string;
  @Field() pickupWindowEnd:string;
  @Field() maxCostPerKm:string;
}
@ObjectType()
export class RecurringEnrollmentView {
  @Field(()=>[Int],{nullable:true}) pendingWeekdays?:number[];
  @Field(() => Date, { nullable: true }) nextBookedDropoffAt?: Date;
  @Field(() => String, { nullable: true }) driverName?: string;
  @Field(() => String, { nullable: true }) driverAvatarUrl?: string;
  @Field(() => String, { nullable: true }) vehicleModel?: string;
  @Field(() => [String], { nullable: true }) retainedUpcomingDates?: string[];
  @Field(() => Boolean, { nullable: true }) stoppedByDriver?: boolean;
  @Field(() => Boolean, { nullable: true }) waitingForTrips?: boolean;
  @Field(()=>ID) id:string;
  @Field(()=>ID) templateId:string;
  @Field(()=>ID) passengerId:string;
  @Field(()=>EnrollmentMode) mode:EnrollmentMode;
  @Field(()=>EnrollmentStatus) status:EnrollmentStatus;
  @Field(()=>Int) version:number;
  @Field(()=>Int) templateVersion:number;
  @Field(()=>RecurringScopeView) scope:RecurringScopeView;
  @Field(()=>RecurringScopeView,{nullable:true}) approvedScope:RecurringScopeView|null;
  @Field(()=>Date) createdAt:Date;
  @Field(()=>Date,{nullable:true}) approvedAt:Date|null;
  @Field(()=>Date,{nullable:true}) stoppedAt:Date|null;
  @Field(() => String, { nullable: true }) passengerAvatarUrl?: string | null;
  @Field({nullable:true}) passengerName?:string;
  @Field({nullable:true}) originName?:string;
  @Field({nullable:true}) destinationName?:string;
}
@ObjectType()
export class RecurringEnrollmentPage {
  @Field(()=>[RecurringEnrollmentView]) items:RecurringEnrollmentView[];
  @Field() hasNextPage:boolean;
  @Field({nullable:true}) endCursor?:string;
}
@ObjectType()
export class RecurringEnrollmentDateView {
  @Field(()=>ID) id:string;
  @Field(()=>ID) occurrenceId:string;
  @Field(()=>ID) tripId:string;
  @Field(()=>ID,{nullable:true}) bookingId?:string;
  @Field() localDate:string;
  @Field() state:string;
  @Field({nullable:true}) reasonCode?:string;
  @Field(()=>Date,{nullable:true}) priorityUntil?:Date;
  @Field(()=>Date,{nullable:true}) releasedAt?:Date;
  @Field({nullable:true}) releaseReason?:string;
  @Field(()=>Int) seatsBooked:number;
  @Field() tripStatus:string;
  @Field(()=>Date) departureTime:Date;
  @Field(()=>ID,{nullable:true}) replacementTripId?:string;
  @Field(()=>ID) currentTripId:string;
  @Field({nullable:true}) bookingStatus?:string;
  @Field(()=>Date,{nullable:true}) plannedPickupTime?:Date;
  @Field(()=>Date,{nullable:true}) plannedDropoffTime?:Date;
  @Field(()=>RecurringScopeView) acceptedScope:RecurringScopeView;
}
@ObjectType()
export class RecurringEnrollmentDatePage {
  @Field(()=>[RecurringEnrollmentDateView]) items:RecurringEnrollmentDateView[];
  @Field() hasNextPage:boolean;
  @Field({nullable:true}) endCursor?:string;
}
@ObjectType()
export class RecurringEnrollmentExceptionView {
  @Field(()=>ID) id:string;
  @Field() fromLocalDate:string;
  @Field() throughLocalDate:string;
  @Field() reason:string;
}
@ObjectType()
export class RecurringEnrollmentOutcomeView {
  @Field(()=>ID) enrollmentId:string;
  @Field(()=>ID) occurrenceId:string;
  @Field() state:string;
  @Field({nullable:true}) reasonCode?:string;
  @Field(()=>ID,{nullable:true}) bookingId?:string;
}
@ObjectType()
export class RecurringCancellationBookingView {
  @Field(()=>ID) bookingId:string;
  @Field() localDate:string;
  @Field() eligible:boolean;
  @Field({nullable:true}) reason?:string;
}
@ObjectType()
export class RecurringCancellationPreviewView {
  @Field(()=>ID) enrollmentId:string;
  @Field(()=>ID) previewToken:string;
  @Field(()=>[RecurringCancellationBookingView]) bookings:RecurringCancellationBookingView[];
}
@ObjectType()
export class RecurringCancellationOutcomeView {
  @Field(()=>ID) bookingId:string;
  @Field() state:string;
  @Field({nullable:true}) reason?:string;
}
@ObjectType()
export class RecurringCancellationResultView {
  @Field(()=>ID) enrollmentId:string;
  @Field() stopped:boolean;
  @Field(()=>[RecurringCancellationOutcomeView]) outcomes:RecurringCancellationOutcomeView[];
}
