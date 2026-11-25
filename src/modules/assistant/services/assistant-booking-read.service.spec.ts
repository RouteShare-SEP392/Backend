import { AssistantBookingReadService } from './assistant-booking-read.service';

it('distinguishes booked dates, missing publication and a published schedule without a booking', async () => {
  const scope = { pickupLabel: 'FPT', dropoffLabel: 'Nhà Văn hóa', weekdays: [2, 6] };
  const mine = jest.fn().mockResolvedValue({
    items: [
      { id: 'booked', status: 'APPROVED', scope, retainedUpcomingDates: ['2026-11-28'] },
      { id: 'unpublished', status: 'APPROVED', scope, waitingForTrips: true },
      { id: 'no-booking', status: 'APPROVED', scope, waitingForTrips: false },
    ],
  });
  const service = new AssistantBookingReadService({} as never, { mine } as never);
  const result = await service.recurring('passenger');
  expect(mine).toHaveBeenCalledWith('passenger', 6, undefined);
  expect(result.recurringItems[0].upcoming).toContain('28/11/2026');
  expect(result.recurringItems[1].upcoming).toContain('Tài xế chưa có chuyến');
  expect(result.recurringItems[2].upcoming).not.toContain('Tài xế chưa có chuyến');
});
