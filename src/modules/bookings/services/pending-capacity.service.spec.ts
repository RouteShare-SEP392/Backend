import { PendingCapacityService } from './pending-capacity.service';

describe('PendingCapacityService.rejectUnfillable', () => {
  it('rejects only pending requests that overlap the filled interval', async () => {
    const bookings = [
      {id: 'overlap-1', tripId: 'trip', seatsBooked: 1, status: 'PENDING', transitionVersion: 1},
      {id: 'overlap-2', tripId: 'trip', seatsBooked: 1, status: 'PENDING', transitionVersion: 1},
      {id: 'disjoint', tripId: 'trip', seatsBooked: 1, status: 'PENDING', transitionVersion: 1},
    ];
    const segments = [
      {booking_id: 'confirmed', trip_leg_id: 'ab', start_fraction: '0', end_fraction: '1', seats_booked: 1, status: 'CONFIRMED'},
      ...bookings.map(b => ({booking_id: b.id, trip_leg_id: b.id === 'disjoint' ? 'bc' : 'ab',
        start_fraction: '0', end_fraction: '1', seats_booked: 1, status: 'PENDING'})),
    ];
    const save = jest.fn(async (booking: unknown) => booking);
    const manager = {query: jest.fn(async (sql: string) => sql.includes('FROM booking_segments') ? segments : []),
      getRepository: () => ({find: async () => bookings, save})};
    const rejected = await new PendingCapacityService().rejectUnfillable(manager as never,
      {id: 'trip', totalSeatsOffered: 1} as never);
    expect(rejected.map(b => b.id)).toEqual(['overlap-1', 'overlap-2']);
    expect(bookings).toEqual([
      expect.objectContaining({status: 'REJECTED', rejectionReasonCode: 'SEATS_UNAVAILABLE', transitionVersion: 2}),
      expect.objectContaining({status: 'REJECTED', rejectionReasonCode: 'SEATS_UNAVAILABLE', transitionVersion: 2}),
      expect.objectContaining({status: 'PENDING', transitionVersion: 1}),
    ]);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('leaves an already-due request for the expiry path instead of assigning a seat-loss reason', async () => {
    const due = {id: 'due', tripId: 'trip', seatsBooked: 1, status: 'PENDING', transitionVersion: 1,
      expiresAt: new Date('2030-01-01T01:00:00Z')};
    const save = jest.fn();
    const manager = {query: async () => [
      {booking_id: 'confirmed', trip_leg_id: 'ab', start_fraction: '0', end_fraction: '1', seats_booked: 1, status: 'CONFIRMED'},
      {booking_id: 'due', trip_leg_id: 'ab', start_fraction: '0', end_fraction: '1', seats_booked: 1, status: 'PENDING'},
    ], getRepository: () => ({find: async () => [due], save})};
    const rejected = await new PendingCapacityService().rejectUnfillable(manager as never,
      {id: 'trip', totalSeatsOffered: 1} as never, new Date('2030-01-01T01:00:00Z'));
    expect(rejected).toEqual([]);
    expect(due.status).toBe('PENDING');
    expect(save).not.toHaveBeenCalled();
  });
});
