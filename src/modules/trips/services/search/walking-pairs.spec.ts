import { rankWalkingPairs } from './walking-pairs';
import { WalkingService } from '../../../maps/services/walking.service';

const point = (latitude: number) => ({ latitude, longitude: 106 });
const origin = point(10),
  destination = point(11);
const position = (latitude: number) => ({
  ...point(latitude),
  distanceMeters: 100,
  plannedAt: new Date(Date.now() + 3600000),
  sequenceOrder: 1,
  tripLegId: 'leg',
  fraction: '0.5',
});
const choice = (a: number, b: number) => ({
  pair: { tripId: 't', pickup: position(a), dropoff: position(b) },
});
const a = choice(10.1, 10.8),
  b = choice(10.2, 10.9);
const path = (meters: number) => ({ meters, seconds: 300, polyline: 'abcd' });
afterEach(() => {
  jest.restoreAllMocks();
});
it('uses both directed paths without blocking on estimated walking time', async () => {
  const route = jest
    .fn()
    .mockResolvedValueOnce(path(150))
    .mockResolvedValueOnce(path(900))
    .mockResolvedValueOnce(path(400))
    .mockResolvedValueOnce(path(200));
  const rows = await rankWalkingPairs([a, b], origin, destination, route);
  expect(rows.map((r) => r.score)).toEqual([600, 1050]);
  expect(route).toHaveBeenNthCalledWith(1, origin, a.pair.pickup);
  expect(route).toHaveBeenNthCalledWith(2, a.pair.dropoff, destination);
  const late = choice(10.3, 10.7);
  late.pair.pickup.plannedAt = new Date(Date.now() + 60000);
  expect(
    await rankWalkingPairs([late], origin, destination, async () => path(200)),
  ).toHaveLength(1);
});
it('prefers complete data and preserves stable fallback when routing is unavailable', async () => {
  const rows = await rankWalkingPairs(
    [a, b],
    origin,
    destination,
    async (from) => (from === a.pair.dropoff ? undefined : path(250)),
  );
  expect(rows[0].pair).toBe(b.pair);
  expect(rows[1].dropoffWalk).toBeUndefined();
  expect((await rankWalkingPairs([a, b], origin, destination))[0].pair).toBe(
    a.pair,
  );
});
it('deduplicates Goong bike requests and handles provider failures', async () => {
  const fetchMock = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          routes: [
            {
              legs: [{ distance: { value: 350 }, duration: { value: 37 } }],
              overview_polyline: { points: 'abcd' },
            },
          ],
        }),
      ),
    )
    .mockRejectedValueOnce(new Error());
  const route = new WalkingService({
    get: () => 'test-key',
  } as never).session();
  const result = await Promise.all([
    route(origin, destination),
    route(origin, destination),
    route(destination, origin),
  ]);
  expect(result[0]).toEqual({ meters: 350, seconds: 280, polyline: 'abcd' });
  expect(result[2]).toBeUndefined();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const url = new URL(String(fetchMock.mock.calls[0][0]));
  expect(url.origin).toBe('https://rsapi.goong.io');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    vehicle: 'bike',
    origin: '10,106',
    destination: '11,106',
  });
});

it('treats distances under 5m as zero-walk boundary without calling route provider', async () => {
  const route = jest.fn(async () => ({ meters: 50, seconds: 60, polyline: 'x' }));
  const under5 = { pair: { tripId: 't1', pickup: { ...origin, distanceMeters: 4.9 }, dropoff: { ...destination, distanceMeters: 4.9 } } as never };
  const exact5 = { pair: { tripId: 't2', pickup: { ...origin, distanceMeters: 5 }, dropoff: { ...destination, distanceMeters: 5 } } as never };
  const ranked = await rankWalkingPairs([exact5, under5], origin, destination, route);
  expect(ranked[0].pair.tripId).toBe('t1');
  expect(ranked[0].score).toBe(0);
  expect(route).toHaveBeenCalledTimes(2);
});
