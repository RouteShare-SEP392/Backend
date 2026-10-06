import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DriverProfile } from './entities/driver-profile.entity';
import { DriverVerification } from './entities/driver-verification.entity';
import { DriverViolation } from './entities/driver-violation.entity';
import { DriversService } from './drivers.service';
import { DriversResolver, DriverVerificationResolver } from './drivers.resolver';
import { DriverViolationListener } from './listeners/driver-violation.listener';

@Module({
  imports: [TypeOrmModule.forFeature([DriverProfile, DriverVerification, DriverViolation])],
  providers: [DriversService, DriversResolver, DriverVerificationResolver, DriverViolationListener],
  exports: [DriversService, TypeOrmModule],
})
export class DriversModule {}

