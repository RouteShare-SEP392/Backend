import { AssistantBookingReadService } from './assistant-booking-read.service';

jest.mock('../../trips/services/trips.service', () => ({ TripsService: class {} }));

it('queries both history roles by default and only the requested role when filtered', async () => {
  const listForActor = jest.fn().mockResolvedValue({ items: [] });
  const driverTripHistory = jest.fn().mockResolvedValue([]);
  const service = new AssistantBookingReadService(
    { listForActor } as never, {} as never, { driverTripHistory } as never,
  );
  await service.page('owner', 'HISTORY');
  expect(listForActor).toHaveBeenCalledTimes(1);
  expect(driverTripHistory).toHaveBeenCalledWith('owner', undefined, 7);
  await service.page('owner', 'HISTORY', undefined, 'PASSENGER');
  expect(listForActor).toHaveBeenCalledTimes(2);
  expect(driverTripHistory).toHaveBeenCalledTimes(1);
  await service.page('owner', 'HISTORY', undefined, 'DRIVER');
  expect(listForActor).toHaveBeenCalledTimes(2);
  expect(driverTripHistory).toHaveBeenCalledTimes(2);
});

it('distinguishes booked dates, missing publication and a published schedule without a booking', async () => {
  const scope = { pickupLabel: 'FPT', dropoffLabel: 'Nhà Văn hóa', weekdays: [2, 6] };
  const mine = jest.fn().mockResolvedValue({
    items: [
      { id: 'booked', status: 'APPROVED', scope, retainedUpcomingDates: ['2026-11-28'] },
      { id: 'unpublished', status: 'APPROVED', scope, waitingForTrips: true },
      { id: 'no-booking', status: 'APPROVED', scope, waitingForTrips: false },
    ],
  });
  const service = new AssistantBookingReadService({} as never, { mine } as never, {} as never);
  const result = await service.recurring('passenger');
  expect(mine).toHaveBeenCalledWith('passenger', 6, undefined);
  expect(result.recurringItems[0].upcoming).toContain('28/11/2026');
  expect(result.recurringItems[1].upcoming).toContain('Tài xế chưa có chuyến');
  expect(result.recurringItems[2].upcoming).not.toContain('Tài xế chưa có chuyến');
});

it('shows an owned published trip even when the user has no passenger bookings', async () => {
  const upcomingPageForPassenger = jest.fn().mockResolvedValue({ items: [] });
  const upcomingPublishedTrips = jest.fn().mockResolvedValue([{
    id: 'driver-trip',
    departureTime: new Date('2030-01-01T01:00:00Z'),
    totalSeatsOffered: 3,
    recurringTemplateId: 'template',
    stops: [
      { sequenceOrder: 2, stopName: 'Điểm đến' },
      { sequenceOrder: 1, stopName: 'Điểm đón' },
    ],
  }]);
  const service = new AssistantBookingReadService(
    { upcomingPageForPassenger } as never,
    {} as never,
    { upcomingPublishedTrips } as never,
  );
  const result = await service.page('owner', 'UPCOMING');
  expect(upcomingPublishedTrips).toHaveBeenCalledWith('owner', undefined, 7);
  expect(result.items).toEqual([]);
  expect(result.driverItems).toEqual([{
    tripId: 'driver-trip',
    originLabel: 'Điểm đón',
    destinationLabel: 'Điểm đến',
    departureTime: '2030-01-01T01:00:00.000Z',
    seatsOffered: 3,
    isRecurringTrip: true,
  }]);
});
