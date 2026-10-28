import { TripSearchService } from './trip-search.service';
import { TripStatus } from '../enums/trip-status.enum';
import { buildPassengerBehaviorProfile } from '../engines/passenger-search-behavior.engine';
import { PassengerSearchBehaviorService } from './passenger-search-behavior.service';

describe('TripSearchService behavior ranking', () => {
  it('reorders matches when passenger profile exists', async () => {
    const tripA = { id: 'a', status: TripStatus.PUBLISHED, totalSeatsOffered: 4 };
    const tripB = { id: 'b', status: TripStatus.PUBLISHED, totalSeatsOffered: 4 };
    const position = (tripId: string, lat: number, lng: number) => ({
      tripId,
      pickup: {
        tripLegId: `${tripId}-leg-a`,
        sequenceOrder: 0,
        fraction: '0.200000000',
        latitude: lat,
        longitude: lng,
        distanceMeters: 500,
        plannedAt: new Date(Date.now() + 3600000),
      },
      dropoff: {
        tripLegId: `${tripId}-leg-b`,
        sequenceOrder: 1,
        fraction: '0.800000000',
        latitude: lat + 0.05,
        longitude: lng + 0.05,
        distanceMeters: 500,
        plannedAt: new Date(Date.now() + 7200000),
      },
    });
    const candidates: any = {
      findCandidates: jest.fn(async () => [position('a', 10.95, 106.95), position('b', 10.77, 106.66)]),
    };
    const dataSource: any = {
      getRepository: jest.fn((entity: any) => ({
        find: jest.fn(async () => {
          if (entity.name === 'Trip') return [tripA, tripB];
          return [
            { id: 'a-leg-a', tripId: 'a', sequenceOrder: 0 },
            { id: 'a-leg-b', tripId: 'a', sequenceOrder: 1 },
            { id: 'b-leg-a', tripId: 'b', sequenceOrder: 0 },
            { id: 'b-leg-b', tripId: 'b', sequenceOrder: 1 },
          ];
        }),
      })),
      query: jest.fn(async () => []),
    };
    const profile = buildPassengerBehaviorProfile([
      {
        pickupLatitude: 10.77,
        pickupLongitude: 106.66,
        dropoffLatitude: 10.81,
        dropoffLongitude: 106.69,
        seatsBooked: 1,
        plannedPickupTime: new Date(Date.now() + 3600000),
      },
    ])!;
    const behavior = {
      loadProfile: jest.fn(async () => profile),
      rankMatches: PassengerSearchBehaviorService.prototype.rankMatches.bind({
        /* rankMatches has no this deps */
      }),
    };
    const service = new TripSearchService(
      dataSource,
      { getAppSettings: async () => ({ defaultSearchRadiusMeters: 5000 }) } as any,
      candidates,
      behavior as any,
    );
    const matches = await service.search(
      {
        origin: { latitude: 10.77, longitude: 106.66 },
        destination: { latitude: 10.81, longitude: 106.69 },
        departureTime: new Date(Date.now() + 3600000),
        seatsNeeded: 1,
      } as any,
      'passenger-1',
    );
    expect(matches[0].trip.id).toBe('b');
    expect(matches[0].isBehaviorRecommended).toBe(true);
  });
});
