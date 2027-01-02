import { BookingPointPolicy } from '../../enums/booking-point-policy.enum';
import { withMeetingPolicy } from './meeting-policy';
import { CreateTripInput } from '../../dto/create-trip.input';

it('derives policy even for stale client overrides and preserves the source', () => {
  const input = { bookingPointPolicy: 'ALONG_ROUTE_V1', waypoints: [{allowsPickup:false}, {allowsDropoff:false}] } as CreateTripInput;
  const normalized = withMeetingPolicy(input);
  expect(normalized.bookingPointPolicy).toBe('PUBLISHED_STOPS_V1');
  expect(normalized.waypoints).toEqual(Array(2).fill({allowsPickup:true, allowsDropoff:true}));
  expect(input.waypoints![0].allowsPickup).toBe(false);
  expect(() => withMeetingPolicy({...normalized, waypoints:[]})).toThrow();
  expect(withMeetingPolicy({} as CreateTripInput).bookingPointPolicy).toBe('ALONG_ROUTE_V1');
  expect(withMeetingPolicy({bookingPointPolicy:BookingPointPolicy.ENDPOINTS_ONLY_V1} as CreateTripInput).bookingPointPolicy).toBe('ENDPOINTS_ONLY_V1');
});
