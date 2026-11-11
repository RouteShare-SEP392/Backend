import { TripNoShowService } from './trip-no-show.service';
import { Trip } from '../../entities/trip.entity';
import { Booking } from '../../../bookings/entities/booking.entity';
import { TripStatus } from '../../enums/trip-status.enum';
import { BookingStatus } from '../../../bookings/enums/booking-status.enum';

const deadline = new Date('2026-10-21T15:45:00Z');
function setup(status = TripStatus.PUBLISHED, clock = deadline) {
  const trip = {
    id: 'trip',
    driverId: 'driver',
    departureTime: new Date('2026-10-21T15:30:00Z'),
    status,
  };
  const bookings: Array<Partial<Booking>> = [];
  const manager = {
    findOne: jest.fn(async () => trip),
    find: jest.fn(async () => bookings),
    query: jest.fn(async (sql:string) => sql.includes('recurring_trip_enrollment_occurrences')?[]:[{ now: clock, origin: 'A', destination: 'B', suspendedUntil: new Date('2026-10-22T15:45:00Z') }]),
    save: jest.fn(async (_entity, value) => value),
  };
  let committed = false;
  const db = {
    query: jest.fn(),
    transaction: jest.fn(async (cb) => {
      const value = await cb(manager);
      committed = true;
      return value;
    }),
  };
  const delivery = {
    persist: jest.fn(async () => [{ id: 'notice', recipientId: 'driver' }]),
    enqueueCreated: jest.fn(async () => {
      expect(committed).toBe(true);
    }),
  };
  const violations = { recordExpiry: jest.fn(), recordNoShow: jest.fn() };
  const service = new TripNoShowService(
    db as never,
    delivery as never,
    violations as never,
  );
  return { service, trip, bookings, manager, db, delivery, violations };
}
const passenger = (id: string, status: BookingStatus) => ({
  id,
  tripId: 'trip',
  passengerId: `passenger-${id}`,
  bookingCode: `RS-${id}`,
  status,
  transitionVersion: 2, pickupLabel: 'Pickup', dropoffLabel: 'Dropoff',
  plannedPickupTime: new Date('2026-10-21T15:40:00Z'), seatsBooked: 1,
});
it('expires a pending-only trip and requests without recording a no-show penalty', async () => {
  const ctx = setup();
  ctx.bookings.push(passenger('pending', BookingStatus.PENDING));
  await ctx.service.check('trip');
  expect(ctx.trip.status).toBe(TripStatus.EXPIRED);
  expect(ctx.bookings[0]).toMatchObject({
    status: BookingStatus.EXPIRED,
    transitionVersion: 3,
  });
  expect(ctx.violations.recordExpiry).toHaveBeenCalledWith(
    ctx.manager,
    expect.objectContaining({ tripId: 'trip' }),
  );
  expect(ctx.violations.recordNoShow).not.toHaveBeenCalled();
  expect(ctx.delivery.persist).toHaveBeenCalledWith(
    ctx.manager,
    expect.objectContaining({
      bookingId: 'pending',
      messages: expect.arrayContaining([
        expect.objectContaining({ recipientId: 'driver' }),
        expect.objectContaining({ recipientId: 'passenger-pending' }),
      ]),
    }),
  );
});
it('atomically cancels confirmed and pending bookings with one no-show violation', async () => {
  const ctx = setup();
  ctx.bookings.push(
    passenger('confirmed', BookingStatus.CONFIRMED),
    passenger('pending', BookingStatus.PENDING),
  );
  await ctx.service.check('trip');
  expect(ctx.trip).toMatchObject({
    status: TripStatus.CANCELLED,
    cancellationReason: 'DRIVER_NO_SHOW',
    cancelledBy: null,
  });
  expect(ctx.bookings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        status: BookingStatus.CANCELLED,
        cancelledAt: deadline,
        cancellationReason: 'Tài xế không khởi hành đúng giờ',
        cancelledBy: null,
        transitionVersion: 3,
      }),
    ]),
  );
  expect(ctx.violations.recordNoShow).toHaveBeenCalledWith(
    ctx.manager,
    expect.objectContaining({ passengerIds: ['passenger-confirmed'] }),
  );
  expect(ctx.manager.findOne).toHaveBeenCalledWith(
    Trip,
    expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
  );
  expect(ctx.manager.find).toHaveBeenCalledWith(
    Booking,
    expect.objectContaining({
      lock: { mode: 'pessimistic_write' },
      order: { id: 'ASC' },
    }),
  );
  expect(ctx.delivery.persist).toHaveBeenCalledTimes(3);
  await ctx.service.check('trip');
  expect(ctx.violations.recordNoShow).toHaveBeenCalledTimes(1);
  expect(ctx.delivery.persist).toHaveBeenCalledTimes(3);
});
it('does not expire a trip before its database-clock deadline', async () => {
  const ctx = setup(TripStatus.PUBLISHED, new Date(deadline.getTime() - 1));
  await ctx.service.check('trip');
  expect(ctx.manager.find).not.toHaveBeenCalled();
  expect(ctx.manager.save).not.toHaveBeenCalled();
});
it.each([
  TripStatus.IN_PROGRESS,
  TripStatus.COMPLETED,
  TripStatus.CANCELLED,
  TripStatus.EXPIRED,
])('ignores terminal or started state %s', async (status) => {
  const ctx = setup(status);
  await ctx.service.check('trip');
  expect(ctx.manager.save).not.toHaveBeenCalled();
  expect(ctx.delivery.persist).not.toHaveBeenCalled();
});
it('propagates inbox write failure and never pushes a rolled-back transition', async () => {
  const ctx = setup();
  ctx.delivery.persist.mockRejectedValue(new Error('inbox failed'));
  await expect(ctx.service.check('trip')).rejects.toThrow('inbox failed');
  expect(ctx.delivery.enqueueCreated).not.toHaveBeenCalled();
});
it('does not push when transaction commit fails', async () => {
  const ctx = setup();
  ctx.db.transaction.mockImplementation(async (cb) => {
    await cb(ctx.manager);
    throw new Error('commit failed');
  });
  await expect(ctx.service.check('trip')).rejects.toThrow('commit failed');
  expect(ctx.delivery.enqueueCreated).not.toHaveBeenCalled();
});
it('rolls back on a violation failure before notifying or saving trip state', async () => {
  const ctx = setup();
  ctx.violations.recordExpiry.mockRejectedValue(new Error('violation failed'));
  await expect(ctx.service.check('trip')).rejects.toThrow('violation failed');
  expect(ctx.delivery.persist).not.toHaveBeenCalled();
});

it('includes the passenger segment and actual driver suspension deadline in no-show notices', async () => {
  const ctx = setup();
  ctx.bookings.push(passenger('confirmed', BookingStatus.CONFIRMED));
  await ctx.service.check('trip');
  const batches = ctx.delivery.persist.mock.calls as unknown as Array<[unknown, {messages: Array<{body: string}>}]>;
  expect(batches[0][1].messages[0].body).toContain('Pickup → Dropoff');
  expect(batches[0][1].messages[0].body).toContain('22:40, 21/10');
  expect(batches[1][1].messages[0].body).toContain('A → B');
  expect(batches[1][1].messages[0].body).toContain('22:45, 22/10');
});
