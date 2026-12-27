import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BookingQueryService } from './booking-query.service';

describe('BookingQueryService', () => {
  it('filters future active passenger bookings before paging in pickup order', async () => {
    const id = 'b7ddc675-14a0-49c7-8366-1fedae486d10';
    const time = '2026-11-26T01:00:00.000000Z';
    const query = jest.fn(async (_sql: string, _params?: unknown[]) => [
      { id, cursor_time: time, isRecurringTrip: true },
      { id: 'second', cursor_time: time, isRecurringTrip: false },
    ]);
    const service = new BookingQueryService({ query } as never);
    const first = await service.upcomingPageForPassenger('owner', 1);
    expect(first.items[0]).toMatchObject({ id, isRecurringTrip: true });
    expect(first.hasNextPage).toBe(true);
    expect(query.mock.calls[0][0]).toContain("b.status IN ('PENDING','CONFIRMED')");
    expect(query.mock.calls[0][0]).toContain('b.expires_at>clock_timestamp()');
    expect(query.mock.calls[0][0]).toContain('ORDER BY b.planned_pickup_time,b.id LIMIT $2');
    await service.upcomingPageForPassenger('owner', 1, first.endCursor);
    expect(query.mock.calls[1][1]).toEqual(['owner', 2, time, id]);
  });
  it('does not reveal another passenger booking to a third party', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const service = new BookingQueryService({query} as never);
    await expect(service.findForActor('other', 'booking')).rejects.toBeInstanceOf(NotFoundException);
    expect(query.mock.calls[0][1]).toEqual(['booking', 'other']);
  });

  it('limits the passenger booking list to the authenticated passenger', async () => {
    const query = jest.fn(async (_sql: string, _params?: unknown[]) => []);
    const service = new BookingQueryService({query} as never);
    await service.listForActor('passenger', 20, undefined, 'PASSENGER' as never);
    expect(query.mock.calls[0][0]).toContain('b.passenger_id=$1');
    expect(query.mock.calls[0][0]).not.toContain('OR t.driver_id=$1');
  });

  it('hides trip requests from an unrelated user', async () => {
    const query = jest.fn(async (_sql: string, _params?: unknown[]) => []);
    const service = new BookingQueryService({query} as never);
    await expect(service.listForDriverTrip('other', 'trip', 20)).rejects.toBeInstanceOf(NotFoundException);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('counts pending requests only on the driver published trips', async () => {
    const query = jest.fn(async (_sql: string, _params?: unknown[]) => [{tripId: 'trip', count: 2}]);
    const service = new BookingQueryService({query} as never);
    const result = await service.pendingCountsForDriver('driver');
    expect(result).toEqual([{tripId: 'trip', count: 2}]);
    expect(query.mock.calls[0][0]).toContain("t.status='PUBLISHED'");
    expect(query.mock.calls[0][1]).toEqual(['driver']);
  });

  it('rejects a malformed cursor before it reaches PostgreSQL', async () => {
    const query = jest.fn();
    const service = new BookingQueryService({query} as never);
    const cursor = Buffer.from(JSON.stringify(['2030-01-01T00:00:00Z', '-'.repeat(36)])).toString('base64url');
    await expect(service.listForActor('passenger', 20, cursor)).rejects.toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });
});

it('returns only the authenticated passenger booking id, never a foreign request', async () => {
  const id = 'b7ddc675-14a0-49c7-8366-1fedae486d10';
  const query = jest.fn(async (_sql:string, [owner, request]:string[]) =>
    owner === 'alice' && request === id ? [{id:'saved'}] : []);
  const service = new BookingQueryService({query} as never);
  expect(await service.myBookingIdByRequest('alice',id)).toBe('saved');
  expect(await service.myBookingIdByRequest('bob',id)).toBeNull();
  expect(await service.myBookingIdByRequest('alice',id.replace('10','11'))).toBeNull();
  await expect(service.myBookingIdByRequest('alice','bad')).rejects.toThrow(BadRequestException);
  expect(query).toHaveBeenCalledTimes(3);
  expect(query.mock.calls[0][0]).toMatch(/passenger_id\s*=\s*\$1 AND client_request_id\s*=\s*\$2/i);
});
