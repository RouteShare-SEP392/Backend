import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Vehicle } from './entities/vehicle.entity';
import { VehicleVerification } from './entities/vehicle-verification.entity';
import { DriverProfile } from '../drivers/entities/driver-profile.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { DriversModule } from '../drivers/drivers.module';
import { VehiclesService } from './services/vehicles.service';
import { VehiclesResolver, VehicleVerificationResolver } from './vehicles.resolver';

@Module({
  imports: [
    DriversModule,
    NotificationsModule,
    TypeOrmModule.forFeature([
      Vehicle,
      VehicleVerification,
      DriverProfile,
    ]),
  ],
  providers: [VehiclesService, VehiclesResolver, VehicleVerificationResolver],
  exports: [VehiclesService, TypeOrmModule],
})
export class VehiclesModule {}

