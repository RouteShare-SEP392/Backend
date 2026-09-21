import { registerEnumType } from '@nestjs/graphql';

export enum VehicleVerificationType {
  VEHICLE_REGISTRATION = 'VEHICLE_REGISTRATION',
}

registerEnumType(VehicleVerificationType, {
  name: 'VehicleVerificationType',
  description: 'Loại giấy tờ kiểm định phương tiện (Đăng ký xe / Cà-vẹt)',
});
