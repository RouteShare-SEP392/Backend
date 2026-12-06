import type { EntityManager } from 'typeorm';
import { BookingWalletQuoteService } from './booking-wallet-quote.service';

describe('BookingWalletQuoteService', () => {
  const scope = {
    passengerId: 'passenger',
    tripId: 'trip',
    now: new Date('2026-12-06T16:00:00Z'),
    pickupAt: new Date('2026-12-06T16:55:00Z'),
    dropoffAt: new Date('2026-12-06T18:00:00Z'),
    spans: [
      {
        tripLegId: 'leg',
        startFraction: '0',
        endFraction: '1',
        distanceMeters: 10000,
        costPerKm: '2000',
      },
    ],
    seats: 1,
    discountPercent: 0,
    feePercent: '10',
  };

  function setup(enabled = true) {
    const query = jest.fn();
    return {
      query,
      manager: { query } as unknown as EntityManager,
      service: new BookingWalletQuoteService({
        get: jest.fn().mockReturnValue(enabled ? 'passenger' : undefined),
      } as never),
    };
  }

  it.each([true, false])(
    'hides wallet for a different pickup day or disabled account (enabled=%s)',
    async (enabled) => {
      const { manager, query, service } = setup(enabled);
      await expect(
        service.quote(manager, {
          ...scope,
          pickupAt: new Date('2026-12-06T17:00:00Z'),
        }),
      ).resolves.toBeNull();
      expect(query).not.toHaveBeenCalled();
    },
  );

  it('returns the maximum and available balance for an eligible wallet', async () => {
    const { manager, query, service } = setup();
    query
      .mockResolvedValueOnce([{ available_vnd: '90000' }])
      .mockResolvedValueOnce([{ distance_meters: '10000' }]);
    await expect(service.quote(manager, scope)).resolves.toEqual({
      maximumVnd: '22000',
      availableVnd: '90000',
      reference: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(query.mock.calls[0][0]).toContain('recurring_trip_occurrences');
  });
});
