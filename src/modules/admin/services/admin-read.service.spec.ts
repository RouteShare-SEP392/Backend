import { DataSource } from 'typeorm';
import { TripStatus } from '../../trips/enums/trip-status.enum';
import { AdminReadService } from './admin-read.service';

describe('Admin trip expiry evidence', () => {
  it.each([
    [TripStatus.EXPIRED, true, null, 'NOT_STARTED_WITHOUT_PASSENGERS'],
    [TripStatus.EXPIRED, false, null, 'UNKNOWN'],
    [TripStatus.EXPIRED, true, new Date(), 'UNKNOWN'],
    [TripStatus.CANCELLED, false, null, null],
  ])('reports only expiry supported by lifecycle evidence (%s, %s, %s)', async (status, automaticExpiry, startedAt, expected) => {
    const query = jest.fn().mockResolvedValue([{ status, automaticExpiry, startedAt }]);
    const service = new AdminReadService({ query } as unknown as DataSource);

    await expect(service.tripExpiryReason('trip-id')).resolves.toBe(expected);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('EXPIRED_WITHOUT_PASSENGERS'), ['trip-id']);
  });
});
