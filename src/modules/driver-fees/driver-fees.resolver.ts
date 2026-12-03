import { ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { Args, ID, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { UserRole } from '../users/enums/user-role.enum';
import { FeePeriod, FeePolicy, FeeReport, FeeTopup, FeeWallet, WalletAuditEntry } from './driver-fees.dto';
import { DriverFeesService } from './driver-fees.service';

@Resolver()
@UseGuards(GqlJwtGuard, RolesGuard)
export class DriverFeesResolver {
  constructor(private readonly fees: DriverFeesService) {}

  @Roles(UserRole.ADMIN)
  @Query(() => [WalletAuditEntry])
  adminWalletAudit(
    @Args('page', {type: () => Int, defaultValue: 1}) page: number,
    @Args('exceptionsOnly', {defaultValue: false}) exceptionsOnly: boolean,
    @Args('reference', {defaultValue: ''}) reference: string,
  ) {
    return this.fees.walletAudit(page, exceptionsOnly, reference);
  }

  @Roles(UserRole.ADMIN)
  @Query(() => FeePolicy)
  driverFeePolicy() {
    return this.fees.readPolicy();
  }

  @Query(() => FeeWallet)
  myDriverFeeWallet(@CurrentUser('id') id: string, @Args('page', {type: () => Int, defaultValue: 1}) page: number) {
    return this.fees.wallet(id, page);
  }

  @Query(() => FeeReport)
  myDriverFeeReport(@CurrentUser('id') id: string, @Args('period', {type: () => FeePeriod}) period: FeePeriod, @Args('date', {type: () => Date}) date: Date) {
    return this.fees.report(period, date, id);
  }

  @Mutation(() => FeeTopup)
  requestDriverFeeTopup(@CurrentUser('id') id: string, @Args('amount') amount: string) {
    return this.fees.requestTopup(id, amount);
  }

  @Roles(UserRole.ADMIN)
  @Query(() => FeeWallet)
  adminDriverFeeWallet(@Args('driverId', {type: () => ID}, ParseUUIDPipe) id: string, @Args('page', {type: () => Int, defaultValue: 1}) page: number) {
    return this.fees.wallet(id, page, false);
  }

  @Roles(UserRole.ADMIN)
  @Query(() => FeeReport)
  adminDriverFeeReport(@Args('period', {type: () => FeePeriod}) period: FeePeriod, @Args('date', {type: () => Date}) date: Date,
    @Args('driverId', {type: () => ID, nullable: true}, new ParseUUIDPipe({optional: true})) id?: string) {
    return this.fees.report(period, date, id, false);
  }

  @Roles(UserRole.ADMIN)
  @Query(() => [FeeTopup])
  adminPendingDriverFeeTopups(@Args('page', {type: () => Int, defaultValue: 1}) page: number) {
    return this.fees.pending(page);
  }

  @Roles(UserRole.ADMIN)
  @Mutation(() => ID)
  adminConfirmDriverFeeTopup(@CurrentUser('id') admin: string, @Args('id', {type: () => ID}, ParseUUIDPipe) id: string,
    @Args('bankReference') reference: string, @Args('receivedAmount') amount: string) {
    return this.fees.confirm(admin, id, reference, amount);
  }

  @Roles(UserRole.ADMIN)
  @Mutation(() => Int)
  adminSetDriverFeePolicy(@Args('mode', {type: () => Int}) mode: number) {
    return this.fees.policy(mode);
  }

  @Roles(UserRole.ADMIN)
  @Mutation(() => ID)
  adminTransferLegacyDriverFeeBalance(
    @CurrentUser('id') admin: string,
    @Args('driverId', {type: () => ID}, ParseUUIDPipe) driver: string,
    @Args('requestId', {type: () => ID}, ParseUUIDPipe) id: string,
    @Args('amount') amount: string,
    @Args('reference') reference: string,
  ) {
    return this.fees.transferLegacyBalance(admin, driver, id, amount, reference);
  }

  @Roles(UserRole.ADMIN)
  @Mutation(() => ID)
  adminAdjustDriverFeeWallet(@CurrentUser('id') admin: string,
    @Args('driverId', {type: () => ID}, ParseUUIDPipe) driver: string,
    @Args('requestId', {type: () => ID}, ParseUUIDPipe) id: string,
    @Args('amount') amount: string, @Args('reason') reason: string) {
    return this.fees.adjust(admin, driver, id, amount, reason);
  }
}
