import { ConflictException } from '@nestjs/common';
import { BookingPreviewService } from './booking-preview.service';
import { decodePolyline } from '../../maps/utils/polyline';

describe('BookingPreviewService', () => {
  it('uses a later route passage when the nearest passage is protected',async()=>{
    const alternative={...pair,pickup:{...pair.pickup,tripLegId:'bc',sequenceOrder:1,fraction:'0.000000000'}};
    const query=async(sql:string)=>sql.includes('recurring_trip_enrollment_occurrences')?
      [{id:'right',trip_id:'trip',passenger_id:'regular',seats_booked:2,spans:[{tripLegId:'ab',startFraction:'0.5',endFraction:'1'}],priority_until:new Date('2030-01-01')}]:
      sql.includes('clock_timestamp')?[{now:new Date('2029-01-01')}]:sql.includes('ST_AsGeoJSON')?[{geometry:{coordinates:[[106,10],[107,11]]},distance_meters:620}]:
      sql.includes('ST_LineSubstring')?[{distance_meters:500}]:sql.includes('FROM trip_legs')?
      [{id:'ab',sequence_order:0,distance_meters:1000,cost_per_km:'1000'},{id:'bc',sequence_order:1,distance_meters:1000,cost_per_km:'1000'}]:[];
    const db={query,manager:{query},getRepository:()=>({findOne:async()=>({id:'trip',status:'PUBLISHED',totalSeatsOffered:3,driverId:'driver'})})};
    const service=new BookingPreviewService(db as never,{findForTrip:async()=>pair,findForTripCandidates:async()=>[pair,alternative]} as never,{getAppSettings:async()=>({maxSearchRadiusMeters:5000})} as never);
    await expect(service.preview('outsider',{...input,seatsBooked:2} as never)).resolves.toMatchObject({pickupTripLegId:'bc',availableSeatsOnSegment:3,segmentDistanceMeters:620});
  });
  it('blocks a public party whose interval is protected for an approved recurring holder',async()=>{
    const query=async(sql:string)=>sql.includes('clock_timestamp') && !sql.includes('recurring_trip_enrollment_occurrences')?[{now:new Date('2029-01-01')}]:sql.includes('recurring_trip_enrollment_occurrences')?
      [{id:'right',trip_id:'trip',passenger_id:'regular',seats_booked:2,spans:[{tripLegId:'ab',startFraction:'0.5',endFraction:'1'}],priority_until:new Date('2030-01-01')}]:
      sql.includes('FROM trip_legs')?[{id:'ab',sequence_order:0,distance_meters:1000,cost_per_km:'1000'},{id:'bc',sequence_order:1,distance_meters:1000,cost_per_km:'1000'}]:[];
    const db={query,manager:{query},getRepository:()=>({findOne:async()=>({id:'trip',status:'PUBLISHED',totalSeatsOffered:3,driverId:'driver'})})};
    const service=new BookingPreviewService(db as never,{findForTripCandidates:async()=>[pair]} as never,{getAppSettings:async()=>({maxSearchRadiusMeters:5000})} as never);
    await expect(service.preview('outsider',{...input,seatsBooked:2} as never)).rejects.toBeInstanceOf(ConflictException);
  });
  const input = {tripId: 'trip', pickup: {latitude: 10, longitude: 106}, pickupLabel: 'A',
    dropoff: {latitude: 11, longitude: 107}, dropoffLabel: 'C', seatsBooked: 1};
  const pair = {tripId: 'trip', pickup: {tripLegId: 'ab', sequenceOrder: 0, fraction: '0.500000000',
    longitude: 106, latitude: 10, plannedAt: new Date('2030-01-01T01:00:00Z')},
  dropoff: {tripLegId: 'bc', sequenceOrder: 1, fraction: '0.500000000',
    longitude: 107, latitude: 11, plannedAt: new Date('2030-01-01T02:00:00Z')}};
  it('preserves the quoted passage and rejects stale positions without choosing an alternative', async () => {
    const searchPassage = {
      pickupTripLegId: 'ab', pickupFraction: '0.5', dropoffTripLegId: 'bc', dropoffFraction: '0.5',
    };
    const position = (key: string, point: typeof pair.pickup) => ({
      key, id: point.tripLegId, sequence_order: point.sequenceOrder, fraction: point.fraction,
      planned_at: point.plannedAt, latitude: point.latitude, longitude: point.longitude, distance_meters: 0,
    });
    const positions = [position('pickup', pair.pickup), position('dropoff', pair.dropoff)];
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('ranked WHERE rank=1')) return positions;
      if (sql.includes('clock_timestamp')) return [{ now: new Date('2029-01-01') }];
      if (sql.includes('ST_AsGeoJSON')) return [];
      if (sql.includes('ST_LineSubstring')) return [{ distance_meters: 500 }];
      if (sql.includes('FROM trip_legs')) return ['ab', 'bc'].map((id, sequence_order) => ({
        id, sequence_order, distance_meters: 1000, cost_per_km: '1000',
      }));
      return [];
    });
    const db = { query, manager: { query }, getRepository: () => ({ findOne: async () => ({
      id: 'trip', status: 'PUBLISHED', totalSeatsOffered: 3, driverId: 'driver', platformFeePercentSnapshot: '25',
    }) }) };
    const candidates = { findForTripCandidates: jest.fn() };
    const settings = { getAppSettings: async () => ({ maxSearchRadiusMeters: 5000 }) };
    const service = new BookingPreviewService(db as never, candidates as never, settings as never);
    await expect(service.preview('passenger', { ...input, seatsBooked: 2, searchPassage })).resolves.toMatchObject({
      pickupTripLegId: 'ab', dropoffTripLegId: 'bc', seatsBooked: 2, estimatedTotalAmount: '1250.00',
    });
    positions[0].fraction = '0.51';
    const moved = { ...input, searchPassage, selectedPickup: { latitude: 10.001, longitude: 106 } };
    await expect(service.preview('passenger', moved)).resolves.toMatchObject({
      pickupFraction: '0.510000000', requestedPickupLatitude: input.pickup.latitude,
    });
    await expect(service.preview('passenger', {...input, selectedPickup: moved.selectedPickup})).rejects.toThrow();
    await expect(service.preview('passenger', {...input, searchPassage, selectedDropoff: input.dropoff})).rejects.toThrow();
    await expect(service.preview('passenger', { ...input, searchPassage })).rejects.toBeInstanceOf(ConflictException);
    expect(candidates.findForTripCandidates).not.toHaveBeenCalled();
  });
  it('returns snapped route positions, interval seats and estimated fare without writing', async () => {
    const query = jest.fn(async (sql: string) => sql.includes('clock_timestamp') ? [{now: new Date('2029-01-01')}]
      : sql.includes('ST_AsGeoJSON') ? [{geometry: {coordinates: [[106,10],[106.5,10.5]]}, distance_meters: 420},
          {geometry: {coordinates: [[106.5,10.5],[107,11]]}, distance_meters: 615}]
      : sql.includes('ST_LineSubstring') ? [{distance_meters: 500}]
        : sql.includes('FROM trip_legs') ? [{id: 'ab', sequence_order: 0, distance_meters: 1000, cost_per_km: '1000'},
        {id: 'bc', sequence_order: 1, distance_meters: 1000, cost_per_km: '1000'}]
        : sql.includes('driver_passenger_preferences') ? [{discount_percent: 15}] : []);
    const db = {query, manager: {query}, getRepository: () => ({findOne: async () => ({id: 'trip', status: 'PUBLISHED',
      totalSeatsOffered: 2, driverId: 'driver'})})};
    const candidates = {findForTripCandidates: jest.fn(async () => [pair])};
    const settings = {getAppSettings: async () => ({maxSearchRadiusMeters: 3000, repeatPassengerDiscountMaxPercent: 30})};
    const preview = await new BookingPreviewService(db as never, candidates as never, settings as never)
      .preview('passenger', input as never);
    expect(preview).toMatchObject({pickupTripLegId: 'ab', pickupFraction: '0.500000000',
      dropoffTripLegId: 'bc', dropoffFraction: '0.500000000',
      availableSeatsOnSegment: 2, segmentDistanceMeters: 1035, originalEstimatedTotalAmount: '1100.00',
      estimatedTotalAmount: '935.00', repeatPassengerDiscountPercent: 15});
    expect(candidates.findForTripCandidates).toHaveBeenCalledWith('trip', input.pickup, input.dropoff, 3000);
    expect(db).not.toHaveProperty('transaction');
    expect(decodePolyline(preview.segmentPolyline!)).toEqual([
      {latitude: 10, longitude: 106}, {latitude: 10.5, longitude: 106.5}, {latitude: 11, longitude: 107},
    ]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('ST_Length(segment.line::geography)'), ['trip', JSON.stringify([
      {trip_leg_id: 'ab', start_fraction: 0.5, end_fraction: 1},
      {trip_leg_id: 'bc', start_fraction: 0, end_fraction: 0.5},
    ])]);
  });

  it('rejects a request after the pickup deadline', async () => {
    const db = {query: async () => [{now: new Date('2031-01-01')}],
      getRepository: () => ({findOne: async () => ({id: 'trip', status: 'PUBLISHED', driverId: 'driver'})})};
    const candidates = {findForTripCandidates: async () => [pair]};
    const settings = {getAppSettings: async () => ({maxSearchRadiusMeters: 3000})};
    await expect(new BookingPreviewService(db as never, candidates as never, settings as never)
      .preview('passenger', input as never)).rejects.toBeInstanceOf(ConflictException);
  });
});

it('returns all stop choices beyond the initial limit without pricing every pair', async()=>{
 const now=new Date('2030-01-01T00:00:00Z');
 const query=jest.fn(async(sql:string)=>sql.includes('clock_timestamp')?[{now}]:sql.includes('FROM trip_legs')?
 Array.from({length:6},(_,sequence_order)=>({id:String(sequence_order),sequence_order})):[]);
 const db={query,getRepository:()=>({findOne:async()=>({id:'trip',status:'PUBLISHED',bookingPointPolicy:'PUBLISHED_STOPS_V1',driverId:'driver',totalSeatsOffered:3})})};
 const point=(i:number,end:boolean)=>({stopId:'stop'+i,tripLegId:String(i-Number(end)),sequenceOrder:i-Number(end),fraction:end?'1':'0',distanceMeters:0,plannedAt:new Date(+now+i*60000)});
 const pairs=[];
 for(let i=0;i<6;i++)for(let j=i+1;j<=6;j++)pairs.push({tripId:'trip',pickup:point(i,false),dropoff:point(j,true)});
 const service=new BookingPreviewService(db as never,{findForTripCandidates:async()=>pairs} as never,{getAppSettings:async()=>({meetingStopSuggestionLimit:3,defaultSearchRadiusMeters:5000,defaultSearchTimeWindowMinutes:60})} as never);
 const result=await service.stopChoices('passenger',{tripId:'trip',pickup:{latitude:10,longitude:106},dropoff:{latitude:11,longitude:107},pickupLabel:'A',dropoffLabel:'B',seatsBooked:1,requestedAt:now});
 expect(result.meetingStopSuggestionLimit).toBe(3);
 expect(result.stopOptions).toHaveLength(15);
 expect(result.stopOptions.some(o=>o.pickupStopId==='stop0')).toBe(false);
 expect(query.mock.calls.some(([sql])=>sql.includes('ST_AsGeoJSON'))).toBe(false);
});
