import { UseGuards } from '@nestjs/common';
import { Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { GqlJwtGuard } from '../../common/guards/gql-jwt.guard';
import { DriverWallet } from './dto/driver-wallet.dto';
import { WalletAccountService } from './services/wallet-account.service';

@Resolver()
@UseGuards(GqlJwtGuard)
export class WalletsResolver {
  constructor(private readonly wallets: WalletAccountService) {}

  @Query(() => DriverWallet, { nullable: true })
  myDriverWallet(@CurrentUser('id') driverId: string) {
    return this.wallets.myWallet(driverId);
  }

  @Mutation(() => DriverWallet)
  openDriverWallet(@CurrentUser('id') driverId: string) {
    return this.wallets.open(driverId);
  }
}
