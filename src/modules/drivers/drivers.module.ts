import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DriverProfile } from './entities/driver-profile.entity';
import { DriverVerification } from './entities/driver-verification.entity';
import { DriverViolation } from './entities/driver-violation.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { DriversService } from './services/drivers.service';
import { DriversResolver, DriverVerificationResolver } from './drivers.resolver';
import { DriverViolationService } from './services/driver-violation.service';

@Module({
  imports: [NotificationsModule, TypeOrmModule.forFeature([DriverProfile, DriverVerification, DriverViolation])],
  providers: [DriversService, DriversResolver, DriverVerificationResolver, DriverViolationService],
  exports: [DriversService, TypeOrmModule, DriverViolationService],
})
export class DriversModule {}

