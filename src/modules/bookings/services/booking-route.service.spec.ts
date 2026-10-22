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
});
