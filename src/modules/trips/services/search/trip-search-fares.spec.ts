import { attachSearchFares } from './trip-search-fares';
it('quotes independent intervals in one batch for the same trip', async () => {
  const trip = { id: 't', platformFeePercentSnapshot: '0' };
  const matches: any[] = [{ trip }, { trip }];
  const query = jest.fn(async () =>
    [1, 0].map((option_id) => ({
      option_id,
      trip_id: 't',
      base: String(1000 * (option_id + 1)),
      saved: 0,
    })),
  );
  await attachSearchFares(
    { query } as any,
    matches,
    new Map(
      matches.map((_, i) => [
        String(i),
        [{ tripLegId: 'l', startFraction: 0, endFraction: (i + 1) / 2 }],
      ]),
    ) as any,
    1,
    0,
    'p',
  );
  expect(query).toHaveBeenCalledTimes(1);
  expect(matches.map((m) => Number(m.estimatedTotalAmount))).toEqual([1000, 2000]);
});
