import { Field, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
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
@ObjectType()
export class AdminOperationalRecord {
  @Field(() => ID) id: string;
  @Field() reference: string;
  @Field() subject: string;
  @Field() status: string;
  @Field(() => String, { nullable: true }) amount: string | null;
  @Field(() => String, { nullable: true }) detail: string | null;
  @Field(() => Date) createdAt: Date;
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
  @Field(() => Int) pendingDriverVerifications: number;
  @Field(() => Int) pendingVehicleVerifications: number;
  @Field(() => Int) activeTrips: number;
  @Field(() => Int) openViolations: number;
  @Field(() => [AdminTripStatusCount]) tripsByStatus: AdminTripStatusCount[];
  @Field(() => [AdminDailyCount]) signupsByDay: AdminDailyCount[];
}
