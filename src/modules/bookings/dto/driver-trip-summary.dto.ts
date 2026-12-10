import { Field, Float, ID, Int, ObjectType } from "@nestjs/graphql";

@ObjectType()
export class DriverMapBooking {
  @Field(() => ID) id: string;
  @Field() passengerName: string;
  @Field(() => Int) seatsBooked: number;
  @Field() pickupLabel: string;
  @Field() dropoffLabel: string;
  @Field(() => String, { nullable: true }) pickupMeetingLabel?: string | null;
  @Field(() => String, { nullable: true }) dropoffMeetingLabel?: string | null;
  @Field(() => Date) plannedPickupTime: Date;
  @Field(() => Date) plannedDropoffTime: Date;
  @Field(() => Float, { nullable: true }) pickupLatitude: number | null;
  @Field(() => Float, { nullable: true }) pickupLongitude: number | null;
  @Field(() => Float, { nullable: true }) dropoffLatitude: number | null;
  @Field(() => Float, { nullable: true }) dropoffLongitude: number | null;
}

@ObjectType()
export class DriverSeatInterval {
  @Field(() => ID) tripLegId: string;
  @Field() startFraction: string;
  @Field() endFraction: string;
  @Field() fromLabel: string;
  @Field() toLabel: string;
  @Field(() => Int) reservedSeats: number;
  @Field(() => Int) availableSeats: number;
}
@ObjectType()
export class DriverTripSummary {
  @Field({ nullable: true }) collectedAmount?: string;
  @Field(() => String, { nullable: true }) netCollectedAmount?: string | null;
  @Field(() => String, { nullable: true }) driverWalletCredit?: string | null;
  @Field(() => String, { nullable: true }) walletPlatformCredit?: string | null;
  @Field(() => String, { nullable: true }) cashCollectedAmount?: string | null;
  @Field(() => String, { nullable: true }) cashPlatformFee?: string | null;
  @Field(() => String, { nullable: true }) walletFeeDebited?: string | null;
  @Field(() => String, { nullable: true }) walletFeeOutstanding?: string | null;
  @Field(() => String, { nullable: true }) collectedPlatformFee?: string | null;
  @Field({ nullable: true }) uncollectedAmount?: string;
  @Field({ nullable: true }) finalizedTotalAmount?: string;
  @Field({ nullable: true }) platformFee?: string;
  @Field({ nullable: true }) driverEarnings?: string;
  @Field(() => [DriverMapBooking]) mapBookings: DriverMapBooking[];
  @Field(() => Int) totalSeats: number;
  @Field(() => Int) pendingCount: number;
  @Field(() => Date, { nullable: true }) nextPendingPickup: Date | null;
  @Field(() => Int) confirmedCount: number;
  @Field(() => Int) passengerJourneys: number;
  @Field(() => [DriverSeatInterval]) intervals: DriverSeatInterval[];
}
