import { registerEnumType } from '@nestjs/graphql';

export enum BookingListScope {
  ALL = 'ALL',
  PASSENGER = 'PASSENGER',
}

registerEnumType(BookingListScope, {name: 'BookingListScope'});
