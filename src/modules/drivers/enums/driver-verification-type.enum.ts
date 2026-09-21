import { registerEnumType } from '@nestjs/graphql';

export enum DriverVerificationType {
  IDENTITY_CARD = 'IDENTITY_CARD',
  DRIVER_LICENSE = 'DRIVER_LICENSE',
}

registerEnumType(DriverVerificationType, {
  name: 'DriverVerificationType',
  description: 'Loại tài liệu xác thực tài xế (CCCD hoặc Giấy phép lái xe)',
});
