import { attachSegmentGeometry } from './search-geometry';
import { TripSearchService } from './trip-search.service';
import { TripStatus } from '../../enums/trip-status.enum';
import { resolveSettings } from '../../../settings/settings.registry';

const defaultSettings = () => resolveSettings([]);

describe('TripSearchService interval availability', () => {
  it('quotes the matched interval using the saved 25% fee and pricing distance', async () => {
    const departureTime = new Date(Date.now() + 3600000);
    const trip = { id: 'trip', totalSeatsOffered: 3, platformFeePercentSnapshot: '25.00',
      stops: [{ sequenceOrder: 0, stopName: 'Bến A' }] };
    const pickup = { tripLegId: 'leg', sequenceOrder: 0, fraction: '0.000000000', latitude: 10,
      longitude: 106, distanceMeters: 0, plannedAt: departureTime };
    const dataSource = {
      getRepository: (entity: { name: string }) => ({ find: async () => entity.name === 'Trip'
        ? [trip] : [{ id: 'leg', tripId: trip.id, sequenceOrder: 0 }] }),
      query: jest.fn(async (sql: string) => sql.includes('SELECT totals.*')
        ? [{ option_id: 0, trip_id: trip.id, base: '10000.00', saved: 0, distance_meters: 10000, cost_per_km: '1000.00' }]
        : []),
    };
    const service = new TripSearchService(dataSource as never,
      { getAppSettings: async () => defaultSettings() } as never,
      { findCandidates: async () => [{ tripId: trip.id, pickup, dropoff: { ...pickup, fraction: '0.7' } }] } as never);

    const [match] = await service.search({ departureTime, seatsNeeded: 2,
      origin: { latitude: 10, longitude: 106 }, destination: { latitude: 10, longitude: 106.1 } }, 'passenger');
    expect(match).toMatchObject({
      nearestPickupLabel: 'Bến A',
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
  it('returns the best available pair once per trip, including beyond the first 100 candidates', async () => {
    const trip = { id: 'trip-1', status: TripStatus.PUBLISHED, totalSeatsOffered: 3 };
    const position = (fraction: string) => ({ tripLegId: 'leg', sequenceOrder: 0, fraction,
      latitude: 10, longitude: 106, distanceMeters: 100, plannedAt: new Date(Date.now() + 3600000) });
    const best = { tripId: trip.id, pickup: position('0.100000000'), dropoff: position('0.900000000') };
    const alternative = { ...best, pickup: position('0.200000000') };
    const candidates: any = { findCandidates: jest.fn(async () =>
      [best, ...Array.from({ length: 100 }, () => alternative)]) };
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
    expect(candidates.findCandidates.mock.calls.map((call: any[]) => call[5])).toEqual([0]);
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

  it('checks seats beyond the first 100 occupied pairs', async () => {
    const trip: any = { id: 'trip-1', status: TripStatus.PUBLISHED, totalSeatsOffered: 1 };
    const leg = (id: string, sequenceOrder: number) => ({ id, tripId: trip.id, sequenceOrder });
    const position = (id: string, sequenceOrder: number, fraction: string) => ({ tripLegId: id, sequenceOrder, fraction, latitude: 10, longitude: 106, distanceMeters: 100, plannedAt: new Date(Date.now()+3600000) });
    const pair = (id: string, sequenceOrder: number) => ({ tripId: trip.id, pickup: position(id, sequenceOrder, '0.100000000'), dropoff: position(id, sequenceOrder, '0.900000000') });
    const candidates: any = { findCandidates: jest.fn(async () => [...Array.from({ length: 100 }, () => pair('full', 0)),pair('free', 1)]) };
    const dataSource: any = {
      getRepository: jest.fn((entity: any) => ({ find: jest.fn(async () => entity.name === 'Trip' ? [trip] : [leg('full', 0),leg('free', 1)]) })),
      query: jest.fn(async (sql:string) => sql.includes('recurring_trip_enrollment_occurrences') ? [] : [{ trip_id: trip.id, trip_leg_id: 'full', start_fraction: '0.000000000', end_fraction: '1.000000000', seats_booked: 1 }]),
    };
    const service = new TripSearchService(dataSource, { getAppSettings: async () => defaultSettings() } as any, candidates);
    const matches = await service.search({ origin: { latitude: 10, longitude: 106 }, destination: { latitude: 10, longitude: 106 }, departureTime: new Date(Date.now()+3600000), seatsNeeded: 1 } as any);
    expect(matches.map(match => match.pickupTripLegId)).toEqual(['free']);
    expect(candidates.findCandidates.mock.calls.map((call: any[]) => call[5])).toEqual([0]);
  });

  it('applies admin radius, pickup window and badge threshold to authenticated search', async () => {
    const departureTime = new Date(Date.now() + 2 * 3600000);
    const pickup = { tripLegId: 'leg', sequenceOrder: 0, fraction: '0', latitude: 10,
      longitude: 106, distanceMeters: 800, plannedAt: departureTime };
    const dropoff = { ...pickup, fraction: '1', distanceMeters: 1200 };
    const findCandidates = jest.fn(async () => [{ tripId: 'trip', pickup, dropoff }]);
    const db = { getRepository: (entity: { name: string }) => ({ find: async () => entity.name === 'Trip'
      ? [{ id: 'trip', totalSeatsOffered: 2 }, { id: 'other', totalSeatsOffered: 2 }]
      : [{ id: 'leg', tripId: 'trip', sequenceOrder: 0 }, { id: 'leg', tripId: 'other', sequenceOrder: 0 }] }), query: async () => [] };
    const settings = { ...defaultSettings(), defaultSearchRadiusMeters: 1500,
      defaultSearchTimeWindowMinutes: 25, bestMatchRadiusMeters: 1000 };
    const service = new TripSearchService(db as never, { getAppSettings: async () => settings } as never,
      { findCandidates } as never);
    const input = { departureTime, origin: { latitude: 10, longitude: 106 },
      destination: { latitude: 10, longitude: 106.1 }, seatsNeeded: 1 };
    expect((await service.search(input, 'passenger'))[0].isBestMatch).toBe(false);
    expect(findCandidates).toHaveBeenCalledWith(input, 1500, 1500,
      new Date(+departureTime - 25 * 60000), new Date(+departureTime + 25 * 60000), 0, undefined, 'passenger', 1000);
    settings.searchTripLimit = 1;
    findCandidates.mockResolvedValueOnce([{ tripId: 'trip', pickup, dropoff }, { tripId: 'other', pickup, dropoff }]);
    settings.bestMatchRadiusMeters = 1200;
    const limited = await service.search(input, 'passenger');
    expect(limited).toHaveLength(1);
    expect(limited[0].isBestMatch).toBe(true);
  });
});

it('allocates access routes across trips before alternatives and caps only the ranked winners', async () => {
 const departureTime=new Date(Date.now()+3600000);
 const ids=['far','near','late','fallback','outside'];
 const position=(id:string,latitude:number,fraction:string)=>({
   tripLegId:id,sequenceOrder:0,fraction,latitude,longitude:106,
   distanceMeters:id==='outside'?2100:latitude*10,
   plannedAt:new Date(+departureTime+(id==='late'?60000:0))
 });
 const pair=(id:string,n:number)=>({tripId:id,pickup:position(id,n,'0'),dropoff:position(id,n+1,'1')});
 const db={getRepository:(entity)=>({find:async()=>ids.map(id=>entity.name==='Trip'?
 {id,totalSeatsOffered:2}:{id,tripId:id,sequenceOrder:0})}),query:async()=>[]};
 const route=jest.fn(async (from,to)=>{
   const lat=from.latitude===0?to.latitude:from.latitude;
   if(lat===1)return undefined;
   return {meters:lat>=8?900:lat>=6?350:100,seconds:80,polyline:'abcd'};
 });
 const settings={...defaultSettings(),searchTripLimit:1};
 const service=new TripSearchService(db as never,{getAppSettings:async()=>settings} as never,
 {findCandidates:async()=>[pair('far',8),pair('far',10),pair('near',6),pair('late',4),pair('fallback',1),pair('outside',3)]} as never,
 {session:()=>route} as never);
 const input={origin:{latitude:0,longitude:106},destination:{latitude:12,longitude:106},departureTime,seatsNeeded:1};
 expect((await service.search(input)).map(m=>m.trip.id)).toEqual(['near']);
 expect(route.mock.calls.map(([from,to])=>from.latitude===0?to.latitude:from.latitude)).toEqual([8,9,6,7,1,2,4,5,3,4,10,11]);
 settings.searchTripLimit=5;
 expect((await service.search(input)).map(m=>m.trip.id)).toEqual(['near','far','fallback','late','outside']);
});

it('groups one priced row per pickup, with constant DB calls across limits', async () => {
  const departureTime = new Date(Date.now() + 3600000);
  const trip = { id: 'trip', totalSeatsOffered: 3 };
  const point = (n: number) => ({
    tripLegId: 'leg',
    sequenceOrder: 0,
    fraction: String(n / 10),
    latitude: 10,
    longitude: 106,
    distanceMeters: 0,
    plannedAt: new Date(+departureTime + n * 60000),
    stopId: String(n),
  });
  const pairs = [1, 2, 3, 4].map((n) => ({ tripId: trip.id, pickup: point(n), dropoff: point(8) }));
  const costs: number[] = [];
  for (const meetingStopSuggestionLimit of [1, 3, 6]) {
    const query = jest.fn(async (sql: string, params: any[]) =>
      sql.includes('SELECT totals.*')
        ? JSON.parse(params[0]).map((s: { option_id: number }) => ({
            option_id: s.option_id,
            trip_id: 'trip',
            base: String(5000 + s.option_id * 1000),
            saved: 0,
          }))
        : [],
    );
    const find = jest.fn(async (name: string) =>
      name === 'Trip' ? [trip] : [{ id: 'leg', tripId: 'trip', sequenceOrder: 0 }],
    );
    const service = new TripSearchService(
      { getRepository: (e: any) => ({ find: () => find(e.name) }), query } as never,
      {
        getAppSettings: async () => ({ ...defaultSettings(), meetingStopSuggestionLimit }),
      } as never,
      { findCandidates: async () => pairs } as never,
    );
    const matches = await service.search(
      { departureTime, origin: point(0), destination: point(8), seatsNeeded: 1 },
      'p',
    );
    expect(matches).toHaveLength(1);
    const rows = matches[0].suggestedOptions!;
    expect(rows).toHaveLength(Math.min(4, meetingStopSuggestionLimit));
    expect(new Set(rows.map((r) => r.estimatedTotalAmount)).size).toBe(rows.length);
    expect(matches[0].estimatedTotalAmount).toEqual(rows[0].estimatedTotalAmount);
    expect(matches[0].hasMoreStopChoices).toBe(meetingStopSuggestionLimit < 4);
    costs.push(find.mock.calls.length + query.mock.calls.length);
  }
  expect(new Set(costs).size).toBe(1);
});

it('lazily batches ordered stored leg cuts and omits incomplete segments', async () => {
  const query = jest.fn().mockResolvedValue([
    {
      idx: 0,
      ord: 0,
      points: [
        [106, 10],
        [106.1, 10],
      ],
    },
    {
      idx: 0,
      ord: 1,
      points: [
        [106.1, 10],
        [106, 10],
      ],
    },
  ]);
  const choices = [{ trip: { id: 't' } }, { trip: { id: 't' } }] as any[];
  const span = { tripLegId: 'a', startFraction: '0', endFraction: '1' };
  attachSegmentGeometry(
    { query } as any,
    choices,
    new Map([
      ['0', [span, { ...span, tripLegId: 'b' }]],
      ['1', [span]],
    ]),
  );
  expect(query).not.toHaveBeenCalled();
  expect(await choices[0].segmentPolyline).toBeTruthy();
  expect(await choices[1].segmentPolyline).toBeNull();
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0][0]).toContain('ST_LineSubstring');
});
