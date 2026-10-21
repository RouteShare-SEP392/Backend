jest.mock('@nestjs/bullmq', () => ({InjectQueue: () => () => {}}));
import { ConflictException } from '@nestjs/common';
import { BookingCommandService } from './booking-command.service';

describe('BookingCommandService.create', () => {
  const input = {clientRequestId: 'key', tripId: 'trip', pickup: {latitude: 10, longitude: 106},
    pickupLabel: 'A', pickupTripLegId: 'a', pickupFraction: '0.100000000',
    dropoff: {latitude: 11, longitude: 107}, dropoffLabel: 'B', dropoffTripLegId: 'b',
    dropoffFraction: '0.900000000', seatsBooked: 1};
  it('returns the original booking for an identical retry without writing another notification', async () => {
    const original = {id: 'existing', requestFingerprint: ''};
    const findOne = jest.fn(async () => original);
    const db = {getRepository: () => ({findOne}), transaction: jest.fn()};
    const service = new BookingCommandService(db as never, {} as never, {} as never);
    original.requestFingerprint = service.fingerprint(input as never);
    await expect(service.create('passenger', input as never)).resolves.toBe(original);
    expect(db.transaction).not.toHaveBeenCalled();
  });
  it('rejects a conflicting reuse of the same request key', async () => {
    const db = {getRepository: () => ({findOne: async () => ({requestFingerprint: 'other'})}), transaction: jest.fn()};
    const service = new BookingCommandService(db as never, {} as never, {} as never);
    await expect(service.create('passenger', input as never)).rejects.toBeInstanceOf(ConflictException);
    expect(db.transaction).not.toHaveBeenCalled();
  });
});

describe('BookingCommandService.confirm', () => {
  it('leaves a pending request unchanged when another confirmed booking used the last seat', async () => {
    const booking = {id: 'booking', tripId: 'trip', passengerId: 'passenger', status: 'PENDING',
      seatsBooked: 1, expiresAt: new Date('2030-01-01'), bookingCode: 'RS'};
    const trip = {id: 'trip', driverId: 'driver', status: 'PUBLISHED', totalSeatsOffered: 1};
    const query = jest.fn(async (sql: string) => sql.includes('clock_timestamp') ? [{now: new Date('2029-01-01')}] :
      sql.includes('FROM booking_segments s') ? [{trip_leg_id: 'leg', start_fraction: '0', end_fraction: '1', seats_booked: 1}] : []);
    const manager = {query, getRepository: (entity: {name: string}) => ({findOne: async () => entity.name === 'Trip' ? trip : booking,
      find: async () => [{tripLegId: 'leg', startFraction: '0', endFraction: '1'}], save: jest.fn()})};
    const db = {getRepository: () => ({findOne: async () => booking}), transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager)};
    const queue = {enqueue: jest.fn()};
    const service = new BookingCommandService(db as never, {} as never, queue as never);
    await expect(service.confirm('driver', 'booking')).rejects.toBeInstanceOf(ConflictException);
    expect(queue.enqueue).not.toHaveBeenCalled();
  });
  it('enqueues an expiry notification after committing before returning the expired error', async () => {
    const booking = {id: 'booking', tripId: 'trip', passengerId: 'passenger', status: 'PENDING',
      transitionVersion: 1, expiresAt: new Date('2029-01-01'), bookingCode: 'RS'};
    const trip = {id: 'trip', driverId: 'driver'};
    const save = jest.fn(async () => booking);
    const manager = {query: async () => [{now: new Date('2029-01-01')}],
      getRepository: (entity: {name: string}) => ({findOne: async () => entity.name === 'Trip' ? trip : booking, save})};
    let committed = false;
    const queue = {enqueue: jest.fn(async () => {expect(committed).toBe(true);})};
    const db = {getRepository: () => ({findOne: async () => booking}),
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => {
        const result = await fn(manager);
        committed = true;
        return result;
      }};
    const service = new BookingCommandService(db as never, {} as never, queue as never);
    await expect(service.confirm('driver', 'booking')).rejects.toBeInstanceOf(ConflictException);
    expect(booking.status).toBe('EXPIRED');
    expect(booking.transitionVersion).toBe(2);
    expect(save).toHaveBeenCalledTimes(1);
    expect(queue.enqueue).toHaveBeenCalledTimes(1);
  });
});
