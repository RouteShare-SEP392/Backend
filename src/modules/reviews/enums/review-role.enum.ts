import { registerEnumType } from '@nestjs/graphql';

export enum ReviewRole {
  PASSENGER_TO_DRIVER = 'PASSENGER_TO_DRIVER',
  DRIVER_TO_PASSENGER = 'DRIVER_TO_PASSENGER',
}

registerEnumType(ReviewRole, {
  name: 'ReviewRole',
  description: 'Vai trò đánh giá trong chuyến đi',
});
