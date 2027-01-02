import { BookingPointPolicy } from '../enums/booking-point-policy.enum';
import { createHash } from 'crypto';
import type { RecurringTripTemplate } from '../entities/recurring-trip-template.entity';

export function templateRouteFingerprint(template: RecurringTripTemplate): string {
  const { input, route } = template.prepared;
  const geometry = route.legs.map(leg => leg.points.map(point => [point.longitude, point.latitude]));
  // Keep legacy along-route fingerprints stable. Published permissions affect future consent.
  const scope = input?.bookingPointPolicy === BookingPointPolicy.PUBLISHED_STOPS_V1
    ? { geometry, permissions: (input.waypoints ?? []).map(stop => [!!stop.allowsPickup, !!stop.allowsDropoff]) }
    : input?.bookingPointPolicy === BookingPointPolicy.ENDPOINTS_ONLY_V1
      ? { geometry, policy: input.bookingPointPolicy }
      : geometry;
  return createHash('sha256').update(JSON.stringify(scope)).digest('hex');
}
