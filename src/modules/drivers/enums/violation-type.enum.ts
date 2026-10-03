import { registerEnumType } from '@nestjs/graphql';

export enum ViolationType {
  NO_SHOW_WITH_PASSENGERS = 'NO_SHOW_WITH_PASSENGERS',
  EXPIRED_WITHOUT_PASSENGERS = 'EXPIRED_WITHOUT_PASSENGERS',
  LATE_CANCELLATION = 'LATE_CANCELLATION',
  PASSENGER_REPORT = 'PASSENGER_REPORT',
}

registerEnumType(ViolationType, {
  name: 'ViolationType',
  description: 'Loại vi phạm quy chế hoạt động của tài xế',
});
