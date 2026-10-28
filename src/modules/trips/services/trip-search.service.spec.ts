import { TripSearchService } from './trip-search.service';
import { TripStatus } from '../enums/trip-status.enum';

describe('TripSearchService interval availability', () => {
  it('returns the best available pair once per trip, including across candidate pages', async () => {
    const trip = { id: 'trip-1', status: TripStatus.PUBLISHED, totalSeatsOffered: 3 };
    const position = (fraction: string) => ({ tripLegId: 'leg', sequenceOrder: 0, fraction,
      latitude: 10, longitude: 106, distanceMeters: 100, plannedAt: new Date(Date.now() + 3600000) });
    const best = { tripId: trip.id, pickup: position('0.100000000'), dropoff: position('0.900000000') };
    const alternative = { ...best, pickup: position('0.200000000') };
    const candidates: any = { findCandidates: jest.fn(async (_input, _pick, _drop, _start, _end, offset = 0) =>
      offset === 0 ? [best, ...Array.from({ length: 99 }, () => alternative)] : [alternative]) };
    const dataSource: any = {
      getRepository: jest.fn((entity: any) => ({ find: jest.fn(async () => entity.name === 'Trip' ? [trip] :
        [{ id: 'leg', tripId: trip.id, sequenceOrder: 0 }]) })),
      query: jest.fn(async () => []),
    };
    const behavior = { loadProfile: async () => null, rankMatches: (_p: any, m: any) => m };
    const service = new TripSearchService(dataSource,
      { getAppSettings: async () => ({ defaultSearchRadiusMeters: 5000 }) } as any, candidates, behavior as any);
    const matches = await service.search({ origin: { latitude: 10, longitude: 106 },
      destination: { latitude: 10, longitude: 106 }, departureTime: new Date(Date.now() + 3600000), seatsNeeded: 1 } as any);
    expect(matches).toHaveLength(1);
    expect(matches[0].pickupFraction).toBe(best.pickup.fraction);
    expect(candidates.findCandidates.mock.calls.map((call: any[]) => call[5])).toEqual([0, 100]);
  });

  it('reports the narrowest confirmed interval and ignores pending requests', async () => {
    const trip = { id: 'trip-1', status: TripStatus.PUBLISHED, totalSeatsOffered: 3, departureTime: new Date(), stops: [], pricing: null };
    const dataSource: any = {
      getRepository: jest.fn((entity: any) => ({ find: jest.fn(async () => entity.name === 'Trip' ? [trip] : [
        { id: 'a', tripId: trip.id, sequenceOrder: 0 }, { id: 'b', tripId: trip.id, sequenceOrder: 1 },
      ]) })),
      query: jest.fn(async () => [{ trip_id: trip.id, trip_leg_id: 'a', start_fraction: '0.500000000', end_fraction: '1.000000000', seats_booked: 2 }]),
    };
    const position = (tripLegId: string, sequenceOrder: number, fraction: string) => ({ tripLegId, sequenceOrder, fraction, latitude: 10, longitude: 106, distanceMeters: 100, plannedAt: new Date(Date.now() + 3600000) });
    const candidates: any = { findCandidates: jest.fn(async () => [{ tripId: trip.id, pickup: position('a', 0, '0.250000000'), dropoff: position('b', 1, '0.500000000') }]) };
    const settings: any = { getAppSettings: jest.fn(async () => ({ defaultSearchRadiusMeters: 5000 })) };
    const behavior = { loadProfile: async () => null, rankMatches: (_p: any, m: any) => m };
    const service = new TripSearchService(dataSource, settings, candidates, behavior as any);
    const input: any = { origin: { latitude: 10, longitude: 106 }, destination: { latitude: 10, longitude: 106 }, departureTime: new Date(Date.now() + 3600000), seatsNeeded: 1 };
    expect((await service.search(input))[0].availableSeatsOnSegment).toBe(1);
    input.seatsNeeded = 2;
    expect(await service.search(input)).toHaveLength(0);
    expect(dataSource.query.mock.calls[0][0]).toContain("b.status='CONFIRMED'");
  });

  it('continues to the next spatial page when the first page has no free seats', async () => {
    const trip: any = { id: 'trip-1', status: TripStatus.PUBLISHED, totalSeatsOffered: 1 };
    const leg = (id: string, sequenceOrder: number) => ({ id, tripId: trip.id, sequenceOrder });
    const position = (id: string, sequenceOrder: number, fraction: string) => ({ tripLegId: id, sequenceOrder, fraction, latitude: 10, longitude: 106, distanceMeters: 100, plannedAt: new Date(Date.now()+3600000) });
    const pair = (id: string, sequenceOrder: number) => ({ tripId: trip.id, pickup: position(id, sequenceOrder, '0.100000000'), dropoff: position(id, sequenceOrder, '0.900000000') });
    const candidates: any = { findCandidates: jest.fn(async (_input, _pick, _drop, _start, _end, offset = 0) => offset === 0 ? Array.from({ length: 100 }, () => pair('full', 0)) : [pair('free', 1)]) };
    const dataSource: any = {
      getRepository: jest.fn((entity: any) => ({ find: jest.fn(async () => entity.name === 'Trip' ? [trip] : [leg('full', 0),leg('free', 1)]) })),
      query: jest.fn(async () => [{ trip_id: trip.id, trip_leg_id: 'full', start_fraction: '0.000000000', end_fraction: '1.000000000', seats_booked: 1 }]),
    };
    const behavior = { loadProfile: async () => null, rankMatches: (_p: any, m: any) => m };
    const service = new TripSearchService(dataSource, { getAppSettings: async () => ({ defaultSearchRadiusMeters: 5000 }) } as any, candidates, behavior as any);
    const matches = await service.search({ origin: { latitude: 10, longitude: 106 }, destination: { latitude: 10, longitude: 106 }, departureTime: new Date(Date.now()+3600000), seatsNeeded: 1 } as any);
    expect(matches.map(match => match.pickupTripLegId)).toEqual(['free']);
    expect(candidates.findCandidates.mock.calls.map((call: any[]) => call[5])).toEqual([0,100]);
  });
});
