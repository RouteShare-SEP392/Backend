import { registerEnumType } from '@nestjs/graphql';

export enum BookingPointPolicy {
  PUBLISHED_STOPS_V1 = 'PUBLISHED_STOPS_V1',
  ALONG_ROUTE_V1 = 'ALONG_ROUTE_V1',
}

registerEnumType(BookingPointPolicy, { name: 'BookingPointPolicy' });
