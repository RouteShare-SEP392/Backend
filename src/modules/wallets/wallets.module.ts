import { Module } from '@nestjs/common';
import { WalletLedgerService } from './services/wallet-ledger.service';
import { WalletAccountService } from './services/wallet-account.service';
import { WalletsResolver } from './wallets.resolver';

@Module({
  providers: [WalletLedgerService, WalletAccountService, WalletsResolver],
  exports: [WalletLedgerService],
})
export class WalletsModule {}
