import { Module } from '@nestjs/common';
import { WalletLedgerService } from './services/wallet-ledger.service';
import { WalletAccountService } from './services/wallet-account.service';
import { WalletsResolver } from './wallets.resolver';
import { PayosPayoutClient } from './services/payos-payout-client.service';

@Module({
  providers: [
    WalletLedgerService,
    WalletAccountService,
    WalletsResolver,
    PayosPayoutClient,
  ],
  exports: [WalletLedgerService],
})
export class WalletsModule {}
