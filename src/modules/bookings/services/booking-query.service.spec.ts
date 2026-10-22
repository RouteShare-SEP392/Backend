import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BookingQueryService } from './booking-query.service';

describe('BookingQueryService', () => {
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
