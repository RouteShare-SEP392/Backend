import { Field, Float, ID, InputType, Int, ObjectType } from "@nestjs/graphql";
import { VehicleType } from "../../vehicles/enums/vehicle-type.enum";
import {
  IsDateString,
  IsInt,
  IsNumber,
  Max,
  Min,
  IsOptional,
} from "class-validator";
@InputType()
export class DriverPositionInput {
  @Field(() => Float) @IsNumber() @Min(-90) @Max(90) latitude: number;
  @Field(() => Float) @IsNumber() @Min(-180) @Max(180) longitude: number;
  @Field(() => Float) @IsNumber() @Min(0) @Max(10000) accuracyMeters: number;
  @Field() @IsDateString() sampledAt: string;
  @Field(() => Float)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  sampleSequence: number;
  @Field(() => Float, { nullable: true })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(360)
  bearing?: number;
}
@ObjectType()
export class ActivePosition {
  @Field(() => Float) latitude: number;
  @Field(() => Float) longitude: number;
  @Field(() => Float) accuracyMeters: number;
  @Field(() => Date) sampledAt: Date;
  @Field(() => Float, { nullable: true }) bearing?: number;
}
@ObjectType()
export class ActiveMilestone {
  @Field() id: string;
  @Field() type: string;
  @Field() label: string;
  @Field(() => Float) latitude: number;
  @Field(() => Float) longitude: number;
  @Field(() => Float) routeMeters: number;
  @Field(() => Date, { nullable: true }) appointment?: Date;
  @Field(() => Date, { nullable: true }) eta?: Date;
  @Field(() => Int, { nullable: true }) seats?: number;
  @Field({ nullable: true }) passengerName?: string;
  @Field(() => String, { nullable: true }) passengerPhone?: string | null;
  @Field(() => String, { nullable: true }) passengerAvatarUrl?: string | null;
  @Field(() => ID, { nullable: true }) bookingId?: string;
  @Field(() => Date, { nullable: true }) arrivedAt?: Date;
  @Field(() => Date, { nullable: true }) restArrivedAt?: Date;
  @Field(() => Date, { nullable: true }) restDepartureAt?: Date;
  pendingPickup?: boolean;
  @Field(() => Boolean, { nullable: true }) zeroWait?: boolean;
  waitSeconds?: number;
}
@ObjectType()
export class ActiveUncollectedBooking {
  @Field(() => String, { nullable: true }) baseAmount?: string;
  @Field(() => String, { nullable: true }) discountPercent?: string;
  @Field(() => String, { nullable: true }) discountAmount?: string;
  @Field(() => String, { nullable: true }) platformFee?: string;
  @Field(() => Int, { nullable: true }) pickupSurchargeVnd?: number;
  @Field(() => String, { nullable: true }) driverNetAfterFeesVnd?: string;
  @Field(() => String, { nullable: true }) driverEarnings?: string;
  @Field(() => ID) bookingId: string;
  @Field() passengerName: string;
  @Field() totalAmount: string;
}
@ObjectType()
export class ActiveTripView {
  @Field(() => VehicleType, { nullable: true }) vehicleType?: VehicleType;
  @Field({ nullable: true }) canCancelBeforeBoarding?: boolean;
  @Field({ nullable: true }) supportsDropoffSettlement?: boolean;
  @Field(() => [ActiveUncollectedBooking], { nullable: true })
  uncollectedBookings?: ActiveUncollectedBooking[];
  @Field(() => ID, { nullable: true }) nextMilestoneId?: string;
  @Field(() => [String], { nullable: true }) allowedActions?: string[];
  @Field({ nullable: true }) actionBlockedReason?: string;
  @Field(() => ID) tripId: string;
  @Field(() => ID) viewerId: string;
  @Field() role: string;
  @Field(() => ID, { nullable: true }) bookingId?: string;
  @Field(() => Date, { nullable: true }) boardedAt?: Date;
  @Field() status: string;
  @Field(() => Date, { nullable: true }) actualStartedAt?: Date;
  @Field({ nullable: true }) routePolyline?: string;
  @Field({ nullable: true }) fullRoutePolyline?: string;
  @Field(() => ActivePosition, { nullable: true }) position?: ActivePosition;
  @Field() positionQuality: string;
  @Field(() => [ActiveMilestone]) milestones: ActiveMilestone[];
  @Field(() => Int) pendingCount: number;
  @Field(() => Int) viewerPollSeconds: number;
  @Field(() => Int) uploadSeconds: number;
  @Field(() => Int) stationarySeconds: number;
  @Field(() => Int) gpsMaxAgeSeconds: number;
  @Field(() => Int, { nullable: true }) proximityMeters?: number;
  @Field(() => Float, { nullable: true }) distanceToNextMeters?: number;
}
