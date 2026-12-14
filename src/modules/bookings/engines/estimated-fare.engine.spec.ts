import { estimateBookingFare } from './estimated-fare.engine';

describe('estimateBookingFare', () => {
  it('rejects missing pricing geometry instead of treating SQL NULL as a free ride', async () => {
    const manager = { query: async () => [{ distance_meters: null }] };
    await expect(estimateBookingFare(manager as never,
      [{ tripLegId: 'leg', startFraction: '0', endFraction: '1', distanceMeters: 10000, costPerKm: '1000' }],
      [], 1)).rejects.toThrow('Không thể ước tính chi phí chặng.');
  });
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

  it('rejects invalid seat counts and non-positive span boundaries', async () => {
    const manager = { query: async () => [{ distance_meters: 1000 }] };
    await expect(
      estimateBookingFare(manager as never, [{ tripLegId: 'leg', startFraction: '0', endFraction: '1', distanceMeters: 10000, costPerKm: '1000' }], [], 0),
    ).rejects.toThrow('Số ghế không hợp lệ.');
    await expect(
      estimateBookingFare(manager as never, [{ tripLegId: 'leg', startFraction: '0.5', endFraction: '0.5', distanceMeters: 10000, costPerKm: '1000' }], [], 1),
    ).rejects.toThrow('Chặng đặt chỗ không hợp lệ.');
  });
});
