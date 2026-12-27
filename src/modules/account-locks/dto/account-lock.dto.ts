import { Field, GraphQLISODateTime, ID, InputType, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export enum AccountLockState {
  PENDING = 'PENDING',
  LOCKED = 'LOCKED',
  CANCELLED = 'CANCELLED',
  UNLOCKED = 'UNLOCKED',
}
registerEnumType(AccountLockState, { name: 'AccountLockState' });

/** What the account holder may see: no admin identity. */
@ObjectType()
export class MyAccountLock {
  @Field(() => ID) id: string;
  @Field(() => AccountLockState) state: AccountLockState;
  @Field() reason: string;
  @Field(() => GraphQLISODateTime) requestedAt: Date;
  @Field(() => GraphQLISODateTime, { nullable: true }) lockedAt: Date | null;
}

@ObjectType()
export class AccountLock extends MyAccountLock {
  @Field(() => String, { nullable: true }) requestedByName: string | null;
  @Field(() => String, { nullable: true }) endedByName: string | null;
  @Field(() => GraphQLISODateTime, { nullable: true }) endedAt: Date | null;
  @Field(() => String, { nullable: true }) endReason: string | null;
}

/** Work that must finish before the account can be locked. */
@ObjectType()
export class AccountLockObligations {
  @Field(() => Int) driverTrips: number;
  @Field(() => Int, { description: 'Lượt đặt đã xác nhận trên các chuyến đó.' }) driverTripBookings: number;
  @Field(() => Int) passengerBookings: number;
  @Field(() => Int) unsettledPayments: number;
}

@InputType()
export class RequestAccountLockInput {
  @Field(() => ID) @IsUUID() userId: string;
  @Field() @IsString() @MinLength(5) @MaxLength(500) reason: string;
}

@InputType()
export class EndAccountLockInput {
  @Field(() => ID) @IsUUID() lockId: string;
  @Field() @IsString() @MinLength(5) @MaxLength(500) reason: string;
}
