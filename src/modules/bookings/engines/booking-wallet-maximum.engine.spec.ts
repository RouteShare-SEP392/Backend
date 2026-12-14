import type { EntityManager } from 'typeorm';
import { bookingWalletMaximum } from './booking-wallet-maximum.engine';

it.each([1, 3])(
  'prices a %i-seat booking as the sole party on each booked interval',
  async (seats) => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ distance_meters: '10000' }])
      .mockResolvedValueOnce([{ distance_meters: '5000' }]);
    const amount = await bookingWalletMaximum(
      { query } as unknown as EntityManager,
      [
        {
          tripLegId: 'leg-a',
          startFraction: '0.5',
          endFraction: '1',
          distanceMeters: 20000,
          costPerKm: '2000',
        },
        {
          tripLegId: 'leg-b',
          startFraction: '0',
          endFraction: '0.5',
          distanceMeters: 10000,
          costPerKm: '3000',
        },
      ],
      seats,
      5,
      '10',
      2000,
    );
    // 35,000 + 10% platform fee, then 5% discount and rounding.
    expect(amount.toString()).toBe("38575");
    expect(query.mock.calls.map(([, parameters]) => parameters)).toEqual([
      ['leg-a', 0.5, 1],
      ['leg-b', 0, 0.5],
    ]);
  },
);
