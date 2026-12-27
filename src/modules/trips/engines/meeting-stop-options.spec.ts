import { compareStops } from './meeting-stop-options';
const now = Date.parse('2026-12-23T07:26:00+07:00');
function choice(minutes: number, seconds?: number) {
  const point = {
    plannedAt: new Date(now + minutes * 60000),
    distanceMeters: 500,
    sequenceOrder: minutes,
  };
  return {
    pair: { pickup: point, dropoff: point, tripId: 't' },
    score: 1000,
    pickupWalk: seconds === undefined ? undefined : { seconds },
  };
}
it('prefers reachable stops over unknown and late stops', () => {
  const late = choice(4, 420),
    ok = choice(12, 420),
    unknown = choice(5);
  expect([late, ok, unknown].sort((a, b) => compareStops(a, b, now, now))).toEqual([
    ok,
    unknown,
    late,
  ]);
  expect(compareStops(choice(4, 240), unknown, now, now)).toBeLessThan(0);
});

import { selectStopSuggestions } from './meeting-stop-options';
it('ranks by access before clock and keeps distinct stop visits', () => {
  const rows = [4, 12, 12, 13, 14].map((min, i) => {
    const c = choice(min, 60);
    return {
      ...c,
      score: i ? 200 + i : 6405,
      pair: { ...c.pair, pickup: { ...c.pair.pickup, stopId: String(min) } },
    };
  });
  const sorted = rows.sort((a, b) => compareStops(a, b, now, now));
  for (const n of [1, 3, 6])
    expect(selectStopSuggestions(sorted, n).map((c) => c.pair.pickup.stopId)).toEqual(
      ['12', '13', '14', '4'].slice(0, n),
    );
});
