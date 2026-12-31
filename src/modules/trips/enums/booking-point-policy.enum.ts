import { registerEnumType } from '@nestjs/graphql';

export enum BookingPointPolicy {
  ENDPOINTS_ONLY_V1 = 'ENDPOINTS_ONLY_V1',
  PUBLISHED_STOPS_V1 = 'PUBLISHED_STOPS_V1',
  ALONG_ROUTE_V1 = 'ALONG_ROUTE_V1',
}

registerEnumType(BookingPointPolicy, { name: 'BookingPointPolicy' });

export function usesFixedStops(policy?: BookingPointPolicy | null) {
  return policy === BookingPointPolicy.PUBLISHED_STOPS_V1 || policy === BookingPointPolicy.ENDPOINTS_ONLY_V1;
}
