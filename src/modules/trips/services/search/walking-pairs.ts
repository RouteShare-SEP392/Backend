import type { WalkingService } from '../../../maps/services/walking.service';
import type { LatLngInput } from '../../../maps/dto/lat-lng.input';
import type { RouteCandidatePair } from './trip-route-candidates.service';

export async function rankWalkingPairs<T extends { pair: RouteCandidatePair }>(
  choices: T[],
  origin: LatLngInput,
  destination: LatLngInput,
  route?: ReturnType<WalkingService['session']>,
) {
  const measured = await Promise.all(
    choices.map(async (choice) => {
      const { pickup, dropoff } = choice.pair;
      const [pickupWalk, dropoffWalk] = await Promise.all([
        pickup.distanceMeters >= 5 ? route?.(origin, pickup) : undefined,
        dropoff.distanceMeters >= 5 ? route?.(dropoff, destination) : undefined,
      ]);
      const score =
        (pickupWalk?.meters ?? (pickup.distanceMeters < 5 ? 0 : Infinity)) +
        (dropoffWalk?.meters ?? (dropoff.distanceMeters < 5 ? 0 : Infinity));
      return { ...choice, pickupWalk, dropoffWalk, score };
    }),
  );
  return measured.sort((a, b) => a.score - b.score);
}
