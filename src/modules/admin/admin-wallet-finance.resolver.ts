import { UseGuards } from '@nestjs/common';
import { Args, Field, Int, ObjectType, Query, Resolver } from '@nestjs/graphql';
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
