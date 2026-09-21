import { registerEnumType } from '@nestjs/graphql';

export enum VehicleType {
  CAR_4_SEATS = 'CAR_4_SEATS',
  CAR_7_SEATS = 'CAR_7_SEATS',
  MOTORBIKE = 'MOTORBIKE',
}

registerEnumType(VehicleType, {
  name: 'VehicleType',
  description: 'Loại phương tiện di chuyển',
});
