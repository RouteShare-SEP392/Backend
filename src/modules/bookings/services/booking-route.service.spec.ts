import { BadRequestException } from '@nestjs/common';
import { BookingRouteService } from './booking-route.service';

describe('BookingRouteService', () => {
  it('rejects a stale selected passage instead of trusting client fractions', async () => {
    const manager = {query: jest.fn().mockResolvedValue([])};
    const service = new BookingRouteService({getAppSettings: async () => ({maxSearchRadiusMeters: 5000})} as never);
    await expect(service.resolve({tripId: 'trip', pickup: {latitude: 10, longitude: 106},
      dropoff: {latitude: 10.1, longitude: 106.1}, pickupTripLegId: 'leg-a',
      pickupFraction: '0.500000000', dropoffTripLegId: 'leg-b', dropoffFraction: '0.500000000'},
      manager as never)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('uses the configured matching radius for published stops at booking creation', async () => {
    const radii: number[] = [];
    const manager = {
      query: jest.fn(async (sql: string, parameters: unknown[]) => {
        if (sql.includes('JOIN trip_stops')) {
          const pickup = radii.length === 0;
          radii.push(Number(parameters[5]));
          return [{
            stop_id: pickup ? 'pickup-stop' : 'dropoff-stop',
            leg_id: pickup ? 'leg-a' : 'leg-b',
            sequence_order: pickup ? 0 : 1,
            latitude: pickup ? 10 : 10.1,
            longitude: pickup ? 106 : 106.1,
            planned_arrival_time: new Date('2030-01-01T01:00:00Z'),
            planned_at: new Date(pickup ? '2030-01-01T01:00:00Z' : '2030-01-01T02:00:00Z'),
            distance: 3,
            meeting_label: pickup ? 'A' : 'B',
          }];
        }
        return [
          { id: 'leg-a', sequence_order: 0 },
          { id: 'leg-b', sequence_order: 1 },
        ];
      }),
    };
    const service = new BookingRouteService({
      getAppSettings: async () => ({ maxSearchRadiusMeters: 5000 }),
    } as never);

    const route = await service.resolve({
      tripId: 'trip',
      pickup: { latitude: 10.00003, longitude: 106 },
      dropoff: { latitude: 10.1, longitude: 106.10003 },
      pickupTripLegId: 'leg-a',
      pickupFraction: '0',
      dropoffTripLegId: 'leg-b',
      dropoffFraction: '1',
    }, manager as never, 'PUBLISHED_STOPS_V1' as never);

    expect(route.pickup.stopId).toBe('pickup-stop');
    expect(route.dropoff.stopId).toBe('dropoff-stop');
    expect(radii).toEqual([5000, 5000]);
  });
});

it('rejects interior fractions on endpoint-only trips before querying route geometry', async () => {
  const service = new BookingRouteService({
    getAppSettings: async () => ({ maxSearchRadiusMeters: 5000 }),
  } as never);
  const manager = { query: jest.fn() };
  await expect(service.resolve({
    tripId: 'trip', pickup: { latitude: 10, longitude: 106 },
    dropoff: { latitude: 10.1, longitude: 106.1 },
    pickupTripLegId: 'leg', pickupFraction: '0.15',
    dropoffTripLegId: 'leg', dropoffFraction: '0.85',
  }, manager as never, 'ENDPOINTS_ONLY_V1' as never)).rejects.toBeInstanceOf(BadRequestException);
  expect(manager.query).not.toHaveBeenCalled();
});
