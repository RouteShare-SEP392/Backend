import { ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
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
  ) {}

  @Query(() => DriverWallet, { nullable: true })
  myDriverWallet(@CurrentUser('id') driverId: string) {
    return this.wallets.myWallet(driverId);
  }

  @Mutation(() => DriverWallet)
  openDriverWallet(@CurrentUser('id') driverId: string) {
    return this.wallets.open(driverId);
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
