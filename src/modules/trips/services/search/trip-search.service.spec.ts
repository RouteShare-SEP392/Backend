import { TripSearchService } from './trip-search.service';
import { TripStatus } from '../../enums/trip-status.enum';
import { resolveSettings } from '../../../settings/settings.registry';

const defaultSettings = () => resolveSettings([]);

describe('TripSearchService interval availability', () => {
  it('quotes the matched interval using the saved 25% fee and pricing distance', async () => {
    const departureTime = new Date(Date.now() + 3600000);
    const trip = { id: 'trip', totalSeatsOffered: 3, platformFeePercentSnapshot: '25.00' };
    const pickup = { tripLegId: 'leg', sequenceOrder: 0, fraction: '0.2', latitude: 10,
      longitude: 106, distanceMeters: 0, plannedAt: departureTime };
    const dataSource = {
      getRepository: (entity: { name: string }) => ({ find: async () => entity.name === 'Trip'
        ? [trip] : [{ id: 'leg', tripId: trip.id, sequenceOrder: 0 }] }),
      query: jest.fn(async (sql: string) => sql.includes('SELECT totals.*')
        ? [{ trip_id: trip.id, base: '10000.00', saved: 0, distance_meters: 10000, cost_per_km: '1000.00' }]
        : []),
    };
    const service = new TripSearchService(dataSource as never,
      { getAppSettings: async () => defaultSettings() } as never,
      { findCandidates: async () => [{ tripId: trip.id, pickup, dropoff: { ...pickup, fraction: '0.7' } }] } as never);

    const [match] = await service.search({ departureTime, seatsNeeded: 2,
      origin: { latitude: 10, longitude: 106 }, destination: { latitude: 10, longitude: 106.1 } }, 'passenger');
    expect(match).toMatchObject({
      estimatedTotalAmount: '12500.00',
      estimatedFareDetails: { distanceMeters: 10000, costPerKm: '1000.00',
        baseAmount: '10000.00', platformFeePercent: '25.00', platformFee: '2500.00' },
    });
  });
  it('preserves an alternative passage until recurring priority admission is checked',async()=>{
    const trip={id:'trip',status:TripStatus.PUBLISHED,totalSeatsOffered:3};
    const position=(fraction:string)=>({tripLegId:'leg',sequenceOrder:0,fraction,latitude:10,longitude:106,distanceMeters:100,plannedAt:new Date(Date.now()+3600000)});
    const best={tripId:'trip',pickup:position('0'),dropoff:position('0.5')};
    const alternative={tripId:'trip',pickup:position('0.5'),dropoff:position('1')};
    const db={getRepository:(entity)=>({find:async()=>entity.name==='Trip'?[trip]:[{id:'leg',tripId:'trip',sequenceOrder:0}]}),
      query:async(sql:string)=>sql.includes('recurring_trip_enrollment_occurrences')?[{id:'right',trip_id:'trip',passenger_id:'regular',seats_booked:2,spans:[{tripLegId:'leg',startFraction:'0',endFraction:'0.5'}],priority_until:new Date(Date.now()+3600000)}]:[]};
    const service=new TripSearchService(db as never,{getAppSettings:async()=>defaultSettings()} as never,{findCandidates:async()=>[best,alternative]} as never);
    const input={origin:{latitude:10,longitude:106},destination:{latitude:10,longitude:106},departureTime:new Date(Date.now()+3600000),seatsNeeded:2};
    const result=await service.search(input);
    expect(result).toHaveLength(1);
    expect(result[0].pickupFraction).toBe('0.5');
    expect((await service.search(input, 'regular'))[0].pickupFraction).toBe('0');
  });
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
    const service = new TripSearchService(dataSource,
      { getAppSettings: async () => defaultSettings() } as any, candidates);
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
      query: jest.fn(async (sql:string) => sql.includes('recurring_trip_enrollment_occurrences') ? [] : [{ trip_id: trip.id, trip_leg_id: 'a', start_fraction: '0.500000000', end_fraction: '1.000000000', seats_booked: 2 }]),
    };
    const position = (tripLegId: string, sequenceOrder: number, fraction: string) => ({ tripLegId, sequenceOrder, fraction, latitude: 10, longitude: 106, distanceMeters: 100, plannedAt: new Date(Date.now() + 3600000) });
    const candidates: any = { findCandidates: jest.fn(async () => [{ tripId: trip.id, pickup: position('a', 0, '0.250000000'), dropoff: position('b', 1, '0.500000000') }]) };
    const settings: any = { getAppSettings: jest.fn(async () => defaultSettings()) };
    const service = new TripSearchService(dataSource, settings, candidates);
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
      query: jest.fn(async (sql:string) => sql.includes('recurring_trip_enrollment_occurrences') ? [] : [{ trip_id: trip.id, trip_leg_id: 'full', start_fraction: '0.000000000', end_fraction: '1.000000000', seats_booked: 1 }]),
    };
    const service = new TripSearchService(dataSource, { getAppSettings: async () => defaultSettings() } as any, candidates);
    const matches = await service.search({ origin: { latitude: 10, longitude: 106 }, destination: { latitude: 10, longitude: 106 }, departureTime: new Date(Date.now()+3600000), seatsNeeded: 1 } as any);
    expect(matches.map(match => match.pickupTripLegId)).toEqual(['free']);
    expect(candidates.findCandidates.mock.calls.map((call: any[]) => call[5])).toEqual([0,100]);
  });

  it('applies admin radius, pickup window and badge threshold to authenticated search', async () => {
    const departureTime = new Date(Date.now() + 2 * 3600000);
    const pickup = { tripLegId: 'leg', sequenceOrder: 0, fraction: '0', latitude: 10,
      longitude: 106, distanceMeters: 800, plannedAt: departureTime };
    const dropoff = { ...pickup, fraction: '1', distanceMeters: 1200 };
    const findCandidates = jest.fn(async () => [{ tripId: 'trip', pickup, dropoff }]);
    const db = { getRepository: (entity: { name: string }) => ({ find: async () => entity.name === 'Trip'
      ? [{ id: 'trip', totalSeatsOffered: 2 }]
      : [{ id: 'leg', tripId: 'trip', sequenceOrder: 0 }] }), query: async () => [] };
    const settings = { ...defaultSettings(), defaultSearchRadiusMeters: 1500,
      defaultSearchTimeWindowMinutes: 25, bestMatchRadiusMeters: 1000 };
    const service = new TripSearchService(db as never, { getAppSettings: async () => settings } as never,
      { findCandidates } as never);
    const input = { departureTime, origin: { latitude: 10, longitude: 106 },
      destination: { latitude: 10, longitude: 106.1 }, seatsNeeded: 1 };
    expect((await service.search(input, 'passenger'))[0].isBestMatch).toBe(false);
    expect(findCandidates).toHaveBeenCalledWith(input, 1500, 1500,
      new Date(+departureTime - 25 * 60000), new Date(+departureTime + 25 * 60000), 0, undefined, 'passenger');
    settings.bestMatchRadiusMeters = 1200;
    expect((await service.search(input, 'passenger'))[0].isBestMatch).toBe(true);
  });

  it('rejects out-of-horizon departureTime and returns empty when search window is inverted', async () => {
    const findCandidates = jest.fn(async () => []);
    const service = new TripSearchService(
      { getRepository: () => ({ find: async () => [] }), query: async () => [] } as never,
      { getAppSettings: async () => ({ ...defaultSettings(), defaultSearchTimeWindowMinutes: -1 }) } as never,
      { findCandidates } as never,
    );
    const past = new Date(Date.now() - 2 * 86400_000);
    await expect(
      service.search({ departureTime: past, origin: { latitude: 10, longitude: 106 }, destination: { latitude: 10, longitude: 106.1 }, seatsNeeded: 1 }),
    ).rejects.toThrow('Chỉ được đăng hoặc tìm chuyến từ hôm nay đến hết 7 ngày tiếp theo.');
    const tomorrow = new Date(Date.now() + 86400_000);
    await expect(
      service.search({ departureTime: tomorrow, origin: { latitude: 10, longitude: 106 }, destination: { latitude: 10, longitude: 106.1 }, seatsNeeded: 1 }),
    ).resolves.toEqual([]);
    expect(findCandidates).not.toHaveBeenCalled();
  });
});
