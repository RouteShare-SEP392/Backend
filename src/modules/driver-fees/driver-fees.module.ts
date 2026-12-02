import { Module } from '@nestjs/common';
import { DriverFeesResolver } from './driver-fees.resolver';
import { DriverFeesService } from './driver-fees.service';

@Module({ providers: [DriverFeesResolver, DriverFeesService] })
export class DriverFeesModule {}
