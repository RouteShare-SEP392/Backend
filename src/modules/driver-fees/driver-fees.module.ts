import { Module } from '@nestjs/common';
import { DriverFeesResolver } from './driver-fees.resolver';
import { DriverFeesService } from './driver-fees.service';
import { WalletsModule } from '../wallets/wallets.module';
import { BookingWalletFeeService } from './services/booking-wallet-fee.service';

@Module({
  imports: [WalletsModule],
  providers: [DriverFeesResolver, DriverFeesService, BookingWalletFeeService],
  exports: [BookingWalletFeeService],
})
export class DriverFeesModule {}
