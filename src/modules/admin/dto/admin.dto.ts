import { DriverVerificationType } from '../../drivers/enums/driver-verification-type.enum';
import { Field, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { Vehicle } from '../../vehicles/entities/vehicle.entity';
import { VerificationStatus } from '../../../common/enums/verification-status.enum';
import { VehicleVerificationType } from '../../vehicles/enums/vehicle-verification-type.enum';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/enums/user-role.enum';
import { UserStatus } from '../../users/enums/user-status.enum';
import { Trip } from '../../trips/entities/trip.entity';
import { TripStatus } from '../../trips/enums/trip-status.enum';

@InputType()
export class AdminPageInput {
  @Field(() => Int, { defaultValue: 1 }) @IsInt() @Min(1) @Max(100000) page = 1;
  @Field(() => Int, { defaultValue: 10 }) @IsInt() @Min(1) @Max(100) pageSize = 10;
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(100) search?: string;
}
@InputType()
export class AdminUsersInput extends AdminPageInput {
  @Field(() => UserRole, { nullable: true }) @IsOptional() @IsEnum(UserRole) role?: UserRole;
  @Field(() => UserStatus, { nullable: true }) @IsOptional() @IsEnum(UserStatus) status?: UserStatus;
}
@InputType()
export class AdminTripsInput extends AdminPageInput {
  @Field(() => TripStatus, { nullable: true }) @IsOptional() @IsEnum(TripStatus) status?: TripStatus;
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID() vehicleId?: string;
}

@InputType()
export class AdminVehiclesInput extends AdminPageInput {
  @Field(() => VerificationStatus, { nullable: true })
  @IsOptional() @IsEnum(VerificationStatus) status?: VerificationStatus;
}

@ObjectType()
export class AdminVehiclePage {
  @Field(() => [Vehicle]) items: Vehicle[];
  @Field(() => Int) total: number;
  @Field(() => Int) page: number;
  @Field(() => Int) pageSize: number;
}

@ObjectType()
export class AdminVehicleReviewRecord {
  @Field(() => ID) id: string;
  @Field(() => VehicleVerificationType) documentType: VehicleVerificationType;
  @Field(() => VerificationStatus) status: VerificationStatus;
  @Field(() => Date) createdAt: Date;
  @Field(() => Date, { nullable: true }) reviewedAt: Date | null;
  @Field(() => String, { nullable: true }) reviewerName: string | null;
  @Field(() => String, { nullable: true }) rejectReason: string | null;
}

@ObjectType()
export class AdminVehicleReviewPage {
  @Field(() => [AdminVehicleReviewRecord]) items: AdminVehicleReviewRecord[];
  @Field(() => Int) total: number;
  @Field(() => Int) page: number;
  @Field(() => Int) pageSize: number;
}
@ObjectType()
export class AdminUserPage {
  @Field(() => [User]) items: User[];
  @Field(() => Int) total: number;
  @Field(() => Int) page: number;
  @Field(() => Int) pageSize: number;
}
@ObjectType()
export class AdminTripPage {
  @Field(() => [Trip]) items: Trip[];
  @Field(() => Int) total: number;
  @Field(() => Int) page: number;
  @Field(() => Int) pageSize: number;
}
@InputType()
export class AdminOperationalFilter {
  @Field({ nullable: true }) @IsOptional() @IsString() @MaxLength(40) status?: string;
  @Field({ nullable: true }) @IsOptional() @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate?: string;
  @Field({ nullable: true }) @IsOptional() @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/) throughDate?: string;
}
@ObjectType()
export class AdminOperationalRecord {
  @Field(() => ID) id: string;
  @Field() reference: string;
  @Field() subject: string;
  @Field() status: string;
  @Field(() => String, { nullable: true }) amount: string | null;
  @Field(() => String, { nullable: true }) detail: string | null;
  @Field(() => Date) createdAt: Date;
  @Field(() => String, { nullable: true }) platformFee?: string | null;
  @Field(() => String, { nullable: true }) receiptAmount?: string | null;
  @Field(() => Date, { nullable: true }) receiptAt?: Date | null;
  @Field(() => String, { nullable: true }) receiptMethod?: string | null;
  @Field(() => ID, { nullable: true }) tripId?: string | null;
  @Field(() => String, { nullable: true }) pushState?: string | null;
  @Field(() => Date, { nullable: true }) pushUpdatedAt?: Date | null;
}
@ObjectType()
export class AdminOperationalPage {
  @Field(() => [AdminOperationalRecord]) items: AdminOperationalRecord[];
  @Field(() => Int) total: number;
  @Field(() => Int) page: number;
  @Field(() => Int) pageSize: number;
}

@ObjectType()
export class AdminTripStatusCount {
  @Field(() => TripStatus) status: TripStatus;
  @Field(() => Int) count: number;
}
@ObjectType()
export class AdminDailyCount {
  @Field() date: string;
  @Field(() => Int) count: number;
}
@ObjectType()
export class AdminDashboardStats {
  @Field(() => Int) totalUsers: number;
  @Field(() => Int) newUsersLast7Days: number;
  @Field(() => Int) approvedDrivers: number;
  @Field(() => Int) pendingDrivers: number;
  @Field(() => Int) pendingDriverVerifications: number;
  @Field(() => Int) pendingVehicleVerifications: number;
  @Field(() => Int) activeTrips: number;
  @Field(() => Int) openViolations: number;
  @Field(() => [AdminTripStatusCount]) tripsByStatus: AdminTripStatusCount[];
  @Field(() => [AdminDailyCount]) signupsByDay: AdminDailyCount[];
}

@InputType()
export class AdminDriverVerificationInput extends AdminPageInput {
  @Field(() => DriverVerificationType, { nullable: true })
  @IsOptional()
  @IsEnum(DriverVerificationType)
  type?: DriverVerificationType;
}

@ObjectType()
export class AdminVerificationCounts {
  @Field(() => Int) drivers: number;
  @Field(() => Int) vehicles: number;
}

@ObjectType()
export class AdminDriverVerificationSummary {
  @Field(() => ID) id: string;
  @Field(() => DriverVerificationType) type: DriverVerificationType;
  @Field() ownerName: string;
  @Field(() => Date) createdAt: Date;
}

@ObjectType()
export class AdminVehicleVerificationSummary {
  @Field(() => ID) id: string;
  @Field() ownerName: string;
  @Field() plateNumber: string;
  @Field() make: string;
  @Field() model: string;
  @Field(() => Date) createdAt: Date;
}

@ObjectType()
export class AdminDriverVerificationPage {
  @Field(() => [AdminDriverVerificationSummary]) items: AdminDriverVerificationSummary[];
  @Field(() => Int) total: number;
  @Field(() => Int) page: number;
  @Field(() => Int) pageSize: number;
}

@ObjectType()
export class AdminVehicleVerificationPage {
  @Field(() => [AdminVehicleVerificationSummary]) items: AdminVehicleVerificationSummary[];
  @Field(() => Int) total: number;
  @Field(() => Int) page: number;
  @Field(() => Int) pageSize: number;
}

@ObjectType()
export class AdminJourneyBooking {
  @Field(() => ID) passengerId: string;
  @Field(() => ID) id: string;
  @Field() bookingCode: string;
  @Field() passengerName: string;
  @Field() status: string;
  @Field(() => Int) seats: number;
  @Field(() => String, { nullable: true }) pickupLabel: string | null;
  @Field(() => String, { nullable: true }) dropoffLabel: string | null;
  @Field(() => Date, { nullable: true }) plannedPickupAt: Date | null;
  @Field(() => Date, { nullable: true }) plannedDropoffAt: Date | null;
  @Field(() => Date, { nullable: true }) arrivedAt: Date | null;
  @Field(() => Date, { nullable: true }) boardedAt: Date | null;
  @Field(() => Date, { nullable: true }) alightedAt: Date | null;
  @Field(() => String, { nullable: true }) reasonCode: string | null;
  @Field(() => String, { nullable: true }) explanation: string | null;
  @Field(() => String, { nullable: true }) finalizedAmount: string | null;
  @Field(() => String, { nullable: true }) receiptAmount: string | null;
  @Field(() => Date, { nullable: true }) receiptAt: Date | null;
  @Field(() => String, { nullable: true }) exemptionReason: string | null;
}

@ObjectType()
export class AdminJourneyBookingPage {
  @Field(() => [AdminJourneyBooking]) items: AdminJourneyBooking[];
  @Field(() => Int) total: number;
  @Field(() => Int) page: number;
  @Field(() => Int) pageSize: number;
}
