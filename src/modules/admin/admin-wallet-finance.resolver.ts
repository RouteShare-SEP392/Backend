import { ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { Args, Field, ID, Int, ObjectType, Query, Resolver } from '@nestjs/graphql';
import { Roles } from '../../common/decorators/roles.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { UserRole } from '../users/enums/user-role.enum';
import { AdminWalletFinanceService } from './services/admin-wallet-finance.service';

@ObjectType()
class AdminWalletFinancePeriod {
  @Field() date: string;
  @Field() endDate: string;
  @Field() accrued: string;
  @Field() collected: string;
  @Field() outstanding: string;
  @Field() deposits: string;
  @Field() withdrawals: string;
  @Field() passengerPaid: string;
}

@ObjectType()
class AdminTripRevenue {
  @Field(() => ID) tripId: string;
  @Field(() => Date) departureTime: Date;
  @Field(() => String, { nullable: true }) driverName: string | null;
  @Field(() => String, { nullable: true }) origin: string | null;
  @Field(() => String, { nullable: true }) destination: string | null;
  @Field(() => Int) bookingCount: number;
  @Field(() => Int) unpaidCount: number;
  @Field(() => String, { nullable: true }) passengerPaid: string | null;
  @Field() platformCollected: string;
}

@ObjectType()
class AdminBookingRevenue {
  @Field(() => ID) bookingId: string;
  @Field() bookingCode: string;
  @Field(() => String, { nullable: true }) passengerName: string | null;
  @Field(() => String, { nullable: true }) fare: string | null;
  @Field(() => String, { nullable: true }) passengerPaid: string | null;
  @Field(() => String, { nullable: true }) paymentMethod: string | null;
  @Field() collectionStatus: string;
  @Field(() => String, { nullable: true }) platformCollected: string | null;
  @Field(() => String, { nullable: true }) driverShare: string | null;
}

@ObjectType()
class AdminWalletFinanceEntry {
  @Field(() => String, { nullable: true }) transactionCode: string | null;
  @Field() id: string;
  @Field() driverId: string;
  @Field() kind: string;
  @Field() amount: string;
  @Field() createdAt: Date;
  @Field(() => String, { nullable: true }) tripId: string | null;
  @Field(() => String, { nullable: true }) bookingId: string | null;
  @Field(() => String, { nullable: true }) feeDue: string | null;
  @Field(() => String, { nullable: true }) outstanding: string | null;
  @Field(() => String, { nullable: true }) passengerPaid: string | null;
  @Field(() => String, { nullable: true }) releasedVnd: string | null;
}

@Resolver()
@UseGuards(GqlJwtGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminWalletFinanceResolver {
  constructor(private readonly finance: AdminWalletFinanceService) {}

  @Query(() => [AdminTripRevenue])
  adminTripRevenue(
    @Args('days', { type: () => Int }) days: number,
    @Args('page', { type: () => Int }) page: number,
  ) {
    return this.finance.trips(days, page);
  }

  @Query(() => [AdminBookingRevenue])
  adminBookingRevenue(
    @Args('tripId', { type: () => ID }, ParseUUIDPipe) tripId: string,
    @Args('page', { type: () => Int }) page: number,
  ) {
    return this.finance.tripBookings(tripId, page);
  }

  @Query(() => [AdminWalletFinancePeriod])
  adminWalletFinanceOverview(
    @Args('days', { type: () => Int }) days: number,
    @Args('weekly') weekly: boolean,
  ) {
    return this.finance.overview(days, weekly);
  }

  @Query(() => [AdminWalletFinanceEntry])
  adminWalletFinanceTransactions(
    @Args('page', { type: () => Int }) page: number,
    @Args('kind') kind: string,
  ) {
    return this.finance.transactions(page, kind);
  }
}
