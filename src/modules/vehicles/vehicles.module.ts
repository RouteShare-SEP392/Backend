import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Vehicle } from './entities/vehicle.entity';
import { VehicleVerification } from './entities/vehicle-verification.entity';
import { DriverProfile } from '../drivers/entities/driver-profile.entity';
import { DriverVerification } from '../drivers/entities/driver-verification.entity';
import { VehiclesService } from './vehicles.service';
import { VehiclesResolver, VehicleVerificationResolver } from './vehicles.resolver';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Vehicle,
      VehicleVerification,
      DriverProfile,
      DriverVerification,
    ]),
  ],
  providers: [VehiclesService, VehiclesResolver, VehicleVerificationResolver],
  exports: [VehiclesService, TypeOrmModule],
})
export class VehiclesModule {}

