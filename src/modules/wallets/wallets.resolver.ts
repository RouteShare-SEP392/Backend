import { ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { WalletBankAccount } from './dto/wallet-bank-account.dto';
import { WalletBankAccountService } from './services/payouts/wallet-bank-account.service';
import { DriverWallet } from './dto/driver-wallet.dto';
import { WalletAccountService } from './services/accounts/wallet-account.service';
import { WalletTopup } from './dto/wallet-topup.dto';
import { WalletTopupRequestService } from './services/topups/wallet-topup-request.service';

@Resolver()
@UseGuards(GqlJwtGuard)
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

  @Mutation(() => WalletTopup)
  requestWalletTopup(
    @CurrentUser('id') driverId: string,
    @Args('clientRequestId', { type: () => ID }, ParseUUIDPipe)
    clientRequestId: string,
    @Args('amountVnd') amountVnd: string,
  ) {
    return this.topups.request(driverId, clientRequestId, amountVnd);
  }

  @Query(() => WalletTopup)
  myWalletTopup(
    @CurrentUser('id') driverId: string,
    @Args('id', { type: () => ID }, ParseUUIDPipe) id: string,
  ) {
    return this.topups.status(driverId, id);
  }
}
