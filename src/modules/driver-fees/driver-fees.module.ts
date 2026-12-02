import { Module } from '@nestjs/common';
import { DriverFeesResolver } from './driver-fees.resolver';
import { DriverFeesService } from './driver-fees.service';
import { WalletLedgerService } from './services/wallet-ledger.service';

@Module({
  providers: [DriverFeesResolver, DriverFeesService, WalletLedgerService],
  exports: [WalletLedgerService],
})
export class DriverFeesModule {}
