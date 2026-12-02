import { Module } from '@nestjs/common';
import { WalletLedgerService } from './services/wallet-ledger.service';

@Module({
  providers: [WalletLedgerService],
  exports: [WalletLedgerService],
})
export class WalletsModule {}
