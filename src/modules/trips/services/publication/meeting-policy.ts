import { CreateTripInput } from '../../dto/create-trip.input';
import { BookingPointPolicy } from '../../enums/booking-point-policy.enum';

export function withMeetingPolicy(input: CreateTripInput): CreateTripInput {
  return {
    ...input,
    bookingPointPolicy: input.waypoints?.length
      ? BookingPointPolicy.PUBLISHED_STOPS_V1
      : BookingPointPolicy.ALONG_ROUTE_V1,
    waypoints: input.waypoints?.map(stop => ({
      ...stop,
      allowsPickup: true,
      allowsDropoff: true,
    })),
  };
}
