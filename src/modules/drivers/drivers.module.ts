import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DriverProfile } from './entities/driver-profile.entity';
import { DriverVerification } from './entities/driver-verification.entity';
import { DriversService } from './drivers.service';
import { DriversResolver } from './drivers.resolver';

@Module({
  imports: [TypeOrmModule.forFeature([DriverProfile, DriverVerification])],
  providers: [DriversService, DriversResolver],
  exports: [DriversService, TypeOrmModule],
})
export class DriversModule {}
