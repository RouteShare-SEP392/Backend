import { ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WalletWorkScheduler } from './queues/wallet-work.processor';
import { WalletWithdrawal } from './dto/wallet-withdrawal.dto';
import { WalletWithdrawalRequestService } from './services/payouts/wallet-withdrawal-request.service';
import {
  WalletHistoryEntry,
  WalletHistoryService,
} from './services/accounts/wallet-history.service';
import { Args, ID, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AllowLockedAccount } from '../../common/decorators/allow-locked-account.decorator';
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
    private readonly withdrawals: WalletWithdrawalRequestService,
    private readonly history: WalletHistoryService,
    private readonly config: ConfigService,
    private readonly work: WalletWorkScheduler,
  ) {}

  @AllowLockedAccount()
  @Query(() => [WalletHistoryEntry])
  myWalletHistory(
    @CurrentUser('id') driverId: string,
    @Args('kind', { defaultValue: 'ALL' }) kind: string,
    @Args('offset', { type: () => Int, defaultValue: 0 }) offset: number,
    @Args('limit', { type: () => Int, defaultValue: 5 }) limit: number,
    @Args('bookingId', { type: () => ID, nullable: true }, new ParseUUIDPipe({ optional: true }))
    bookingId?: string,
  ) {
    return this.history.list(driverId, kind, offset, limit, bookingId);
  }

  @AllowLockedAccount()
  @Query(() => [WalletWithdrawal])
  myWalletWithdrawals(@CurrentUser('id') driverId: string) {
    return this.withdrawals.list(driverId);
  }

  @AllowLockedAccount()
  @Mutation(() => WalletWithdrawal)
  async requestWalletWithdrawal(
    @CurrentUser('id') driverId: string,
    @Args('clientRequestId', { type: () => ID }, ParseUUIDPipe)
    requestId: string,
    @Args('bankAccountId', { type: () => ID }, ParseUUIDPipe)
    bankAccountId: string,
    @Args('amountVnd') amountVnd: string,
  ) {
    const enabled =
      this.config.get<string>('WALLET_PAYOUT_ENABLED') === 'true' &&
      ['CLIENT_ID', 'API_KEY', 'CHECKSUM_KEY'].every((key) =>
        this.config.get<string>(`PAYOS_PAYOUT_${key}`)?.trim(),
      );
    const withdrawal = await this.withdrawals.reserve(
      driverId,
      requestId,
      bankAccountId,
      amountVnd,
      enabled,
    );
    if (enabled && withdrawal.status === 'QUEUED') this.work.wakePayouts();
    return withdrawal;
  }

  @AllowLockedAccount()
  @Query(() => DriverWallet, { nullable: true })
  myDriverWallet(@CurrentUser('id') driverId: string) {
    return this.wallets.myWallet(driverId);
  }

  @Mutation(() => DriverWallet)
  openDriverWallet(@CurrentUser('id') driverId: string) {
    return this.wallets.open(driverId);
  }

  @AllowLockedAccount()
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

  @Mutation(() => String)
  lookupWalletBankBeneficiary(
    @CurrentUser('id') driverId: string,
    @Args('bankBin') bankBin: string,
    @Args('accountNumber') accountNumber: string,
  ) {
    return this.bankAccounts.preview(driverId, bankBin, accountNumber);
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

  @Mutation(() => Boolean)
  async requestWalletTopupCheck(
    @CurrentUser('id') driverId: string,
    @Args('id', { type: () => ID }, ParseUUIDPipe) id: string,
  ) {
    const scheduled = await this.topups.requestCheck(driverId, id);
    if (scheduled) this.work.wakeTopups();
    return scheduled;
  }
}
