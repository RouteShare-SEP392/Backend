import { estimateBookingFare } from './estimated-fare.engine';

describe('estimateBookingFare', () => {
  it('splits cost at existing confirmed passenger boundaries', async () => {
    const manager = {query: jest.fn(async (_sql: string, args: unknown[]) => {
      const start = Number(args[1]), end = Number(args[2]);
      return [{distance_meters: (end - start) * 10000}];
    })};
    const result = await estimateBookingFare(manager as never,
      [{tripLegId: 'leg', startFraction: '0.000000000', endFraction: '1.000000000', distanceMeters: 10000, costPerKm: '1000'}],
      [{tripLegId: 'leg', startFraction: '0.000000000', endFraction: '0.500000000', seatsBooked: 1}], 2);
    expect(result).toBe('8333.33');
  });
});
