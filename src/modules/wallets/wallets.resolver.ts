import { ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { Args, ID, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { UserRole } from '../users/enums/user-role.enum';
import {
  WalletBankAccount,
  WalletBankAccountReview,
} from './dto/wallet-bank-account.dto';
import { WalletBankAccountService } from './services/payouts/wallet-bank-account.service';
import { DriverWallet } from './dto/driver-wallet.dto';
import { WalletAccountService } from './services/accounts/wallet-account.service';
import { WalletTopup } from './dto/wallet-topup.dto';
import { WalletTopupRequestService } from './services/topups/wallet-topup-request.service';

@Resolver()
@UseGuards(GqlJwtGuard, RolesGuard)
export class WalletsResolver {
  constructor(
    private readonly wallets: WalletAccountService,
    private readonly topups: WalletTopupRequestService,
    private readonly bankAccounts: WalletBankAccountService,
  ) {}

  @Query(() => DriverWallet, { nullable: true })
  myDriverWallet(@CurrentUser('id') driverId: string) {
    return this.wallets.myWallet(driverId);
  }

  @Mutation(() => DriverWallet)
  openDriverWallet(@CurrentUser('id') driverId: string) {
    return this.wallets.open(driverId);
  }

  @Query(() => [WalletBankAccount])
  myWalletBankAccounts(@CurrentUser('id') driverId: string) {
    return this.bankAccounts.list(driverId);
  }

  @Mutation(() => WalletBankAccount)
  submitWalletBankAccount(
    @CurrentUser('id') driverId: string,
    @Args('bankBin') bankBin: string,
    @Args('accountNumber') accountNumber: string,
    @Args('accountHolder') accountHolder: string,
  ) {
    return this.bankAccounts.submit(
      driverId,
      bankBin,
      accountNumber,
      accountHolder,
    );
  }

  @Roles(UserRole.ADMIN)
  @Query(() => [WalletBankAccount])
  adminPendingWalletBankAccounts(
    @Args('page', { type: () => Int, defaultValue: 1 }) page: number,
  ) {
    return this.bankAccounts.pending(page);
  }

  @Roles(UserRole.ADMIN)
  @Query(() => WalletBankAccountReview)
  adminWalletBankAccountReview(
    @Args('id', { type: () => ID }, ParseUUIDPipe) id: string,
  ) {
    return this.bankAccounts.reviewDetails(id);
  }

  @Roles(UserRole.ADMIN)
  @Mutation(() => WalletBankAccount)
  adminReviewWalletBankAccount(
    @CurrentUser('id') adminId: string,
    @Args('id', { type: () => ID }, ParseUUIDPipe) id: string,
    @Args('approve') approve: boolean,
  ) {
    return this.bankAccounts.review(adminId, id, approve);
  }

  @Mutation(() => WalletTopup)
  requestWalletTopup(
    @CurrentUser('id') driverId: string,
    @Args('clientRequestId', { type: () => ID }, ParseUUIDPipe)
    clientRequestId: string,
    @Args('amountVnd') amountVnd: string,
  ) {
    return this.topups.request(driverId, clientRequestId, amountVnd);
  }
}
