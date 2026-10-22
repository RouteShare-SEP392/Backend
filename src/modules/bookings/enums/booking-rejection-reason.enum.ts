import { registerEnumType } from '@nestjs/graphql';

export enum BookingRejectionReason {
  DRIVER_DECLINED = 'DRIVER_DECLINED',
  SEATS_UNAVAILABLE = 'SEATS_UNAVAILABLE',
}

registerEnumType(BookingRejectionReason, {name: 'BookingRejectionReason'});
