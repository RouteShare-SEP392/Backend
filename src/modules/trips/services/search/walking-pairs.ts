import { MATCHING } from '../../../../core/route-matching.config';
import type { WalkingService } from '../../../maps/services/walking.service';
import type { LatLngInput } from '../../../maps/dto/lat-lng.input';
import type { RouteCandidatePair } from './trip-route-candidates.service';

export async function rankWalkingPairs<T extends { pair: RouteCandidatePair }>(
  choices: T[],
  origin: LatLngInput,
  destination: LatLngInput,
  route?: ReturnType<WalkingService['session']>,
  threshold = MATCHING.searchAccessThresholdMeters,
) {
  const measured = await Promise.all(
    choices.map(async (choice) => {
      const { pickup, dropoff } = choice.pair;
      const [pickupWalk, dropoffWalk] = await Promise.all([
        pickup.distanceMeters >= threshold ? route?.(origin, pickup) : undefined,
        dropoff.distanceMeters >= threshold ? route?.(dropoff, destination) : undefined,
      ]);
      const score =
        (pickupWalk?.meters ?? (pickup.distanceMeters < threshold ? 0 : Infinity)) +
        (dropoffWalk?.meters ?? (dropoff.distanceMeters < threshold ? 0 : Infinity));
      return { ...choice, pickupWalk, dropoffWalk, score };
    }),
  );
  return measured.sort((a, b) => a.score - b.score);
}
