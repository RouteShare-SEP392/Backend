import { TripRouteCandidatesService } from './trip-route-candidates.service';
import { VehicleType } from '../../../vehicles/enums/vehicle-type.enum';

describe('TripRouteCandidatesService.findForTrip', () => {
  it('restricts the projected route pair to the selected trip and keeps pickup before dropoff', async () => {
    const query = jest.fn(async (sql: string, _params?: unknown[]) => sql.includes('SELECT departure_time')
      ? [{departure_time: '2030-01-01T00:00:00Z', estimated_arrival_time: '2030-01-01T04:00:00Z'}]
      : [{trip_id: 'trip', pickup_leg_id: 'ab', pickup_seq: 0, pickup_fraction: '0.25',
        pickup_lng: 106, pickup_lat: 10, pickup_distance: 20, pickup_at: '2030-01-01T01:00:00Z',
        dropoff_leg_id: 'bc', dropoff_seq: 1, dropoff_fraction: '0.75',
        dropoff_lng: 107, dropoff_lat: 11, dropoff_distance: 30, dropoff_at: '2030-01-01T02:00:00Z'}]);
    const service = new TripRouteCandidatesService({query} as never);
    const result = await service.findForTrip('trip', {latitude: 10, longitude: 106},
      {latitude: 11, longitude: 107}, 3000);
    expect(result).toMatchObject({tripId: 'trip', pickup: {tripLegId: 'ab', fraction: '0.250000000'},
      dropoff: {tripLegId: 'bc', fraction: '0.750000000'}});
    const candidateQuery = query.mock.calls[1];
    expect(candidateQuery[0]).not.toContain('t.departure_time >= $10');
    expect(candidateQuery[0]).toContain('p.planned_at >= $10::timestamptz AND p.planned_at < $11::timestamptz');
    expect(candidateQuery[0]).toContain('p.planned_at > statement_timestamp()');
    expect(candidateQuery[0]).toContain('t.id=$13::uuid');
    expect(candidateQuery[1][12]).toBe('trip');
    expect(candidateQuery[0]).toContain('p.sequence_order<d.sequence_order');
  });
});

describe('TripRouteCandidatesService vehicle filters', () => {
  it('filters eligible trips before paging and preserves exact-type requests', async () => {
    const query = jest.fn(async (_sql: string, _params: unknown[]) => []);
    const service = new TripRouteCandidatesService({ query } as never);
    const origin = { latitude: 10, longitude: 106 };
    const destination = { latitude: 11, longitude: 107 };
    const departureTime = new Date('2030-01-01T01:00:00Z');
    const windowEnd = new Date('2030-01-01T02:00:00Z');
    const input = { origin, destination, departureTime, seatsNeeded: 1 };
    const cars = [VehicleType.CAR_4_SEATS, VehicleType.CAR_7_SEATS];

    await service.findCandidates({ ...input, vehicleTypes: cars }, 3000, 3000, departureTime, windowEnd);
    await service.findCandidates({ ...input, vehicleType: VehicleType.MOTORBIKE, vehicleTypes: cars }, 3000, 3000, departureTime, windowEnd);
    await service.findCandidates(input, 3000, 3000, departureTime, windowEnd);

    const [sql, params] = query.mock.calls[0];
    const eligibleLegs = sql.slice(sql.indexOf('eligible_legs AS'), sql.indexOf('), edges AS'));
    expect(eligibleLegs).toContain('v.vehicle_type::text=ANY($9::text[])');
    expect(params[8]).toEqual(cars);
    expect(query.mock.calls[1][1][8]).toEqual([VehicleType.MOTORBIKE]);
    expect(query.mock.calls[2][1][8]).toBeNull();
  });
});
