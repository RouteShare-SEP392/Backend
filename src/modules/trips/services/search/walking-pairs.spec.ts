import { MATCHING } from '../../../../core/route-matching.config';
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
  expect(await rankWalkingPairs([late], origin, destination, async () => path(200))).toHaveLength(1);
});
it('prefers complete data and preserves stable fallback when routing is unavailable', async () => {
  const rows = await rankWalkingPairs([a, b], origin, destination, async (from) =>
    from === a.pair.dropoff ? undefined : path(250),
  );
  expect(rows[0].pair).toBe(b.pair);
  expect(rows[1].dropoffWalk).toBeUndefined();
  expect((await rankWalkingPairs([a, b], origin, destination))[0].pair).toBe(a.pair);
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

it('shares both directed legs across concurrent searches and preview, then refreshes after expiry', async () => {
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          routes: [
            {
              legs: [{ distance: { value: 350 } }],
              overview_polyline: { points: 'abcd' },
            },
          ],
        }),
      ),
  );
  const service = new WalkingService({ get: () => 'test-key' } as never);
  const clock = jest.spyOn(Date, 'now').mockReturnValue(1000);
  const search = () => rankWalkingPairs([a], origin, destination, service.session());
  await Promise.all([search(), search()]);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const preview = await search();
  expect(preview[0].score).toBe(700);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await service.session()(a.pair.pickup, origin);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  clock.mockReturnValue(301000);
  await search();
  expect(fetchMock).toHaveBeenCalledTimes(5);
});

it('retries unavailable directions in a new session', async () => {
  const fetchMock = jest
    .spyOn(global, 'fetch')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          routes: [
            {
              legs: [{ distance: { value: 125 } }],
              overview_polyline: { points: 'abcd' },
            },
          ],
        }),
      ),
    );
  const service = new WalkingService({ get: () => 'test-key' } as never);
  expect(await service.session()(origin, destination)).toBeUndefined();
  expect((await service.session()(origin, destination))?.meters).toBe(125);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('shares a running path without reducing the next session budget and still serves cached paths at the limit', async () => {
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          routes: [{ legs: [{ distance: { value: 100 } }], overview_polyline: { points: 'abcd' } }],
        }),
      ),
  );
  const service = new WalkingService({ get: () => 'test-key' } as never);
  await service.session()(origin, point(9));
  const first = service.session()(origin, destination);
  const second = service.session();
  const reused = second(origin, destination);
  const paths = Array.from({ length: MATCHING.searchAccessRequestLimit }, (_, i) =>
    second(origin, point(12 + i / 100)),
  );
  expect(second(origin, point(13))).toBeUndefined();
  expect((await second(origin, point(9)))?.meters).toBe(100);
  expect((await Promise.all([first, reused, ...paths])).every((path) => path?.meters === 100)).toBe(
    true,
  );
  expect(fetchMock).toHaveBeenCalledTimes(MATCHING.searchAccessRequestLimit + 2);
});

it.each([4, 1000])('bounds calls and preserves fallback across %i access pairs', async size => {
  let timeout = false;
  const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async () => {
    if (timeout) throw new DOMException('deadline', 'TimeoutError');
    return new Response(JSON.stringify({
      routes: [{ legs: [{ distance: { value: 100 } }], overview_polyline: { points: 'abcd' } }],
    }));
  });
  const choices = Array.from({ length: size }, (_, i) => choice(10.1+i/10000, 10.8+i/10000));
  const service = () => new WalkingService({ get: () => 'test-key' } as never);
  const cached = service();
  const limit = Math.min(size*2, MATCHING.searchAccessRequestLimit);
  for (const mode of ['cold','warm','duplicate','timeout']) {
    timeout = mode === 'timeout';
    const instance = timeout || mode === 'duplicate' ? service() : cached;
    fetchMock.mockClear();
    const start = performance.now();
    const run = () => rankWalkingPairs(choices,origin,destination,instance.session());
    const rows = (await Promise.all(mode === 'duplicate' ? [run(),run()] : [run()])).flat();
    const fallback = rows.filter(row => !Number.isFinite(row.score)).length;
    const calls = fetchMock.mock.calls.length;
    if (process.env.MATCH_BENCH) console.log({size, mode, calls, fallback, ms:Math.round(performance.now()-start)});
    // The second session reuses the first wave without spending its own budget.
    // It can therefore measure extra paths, but never fetch the same URL twice.
    if (mode === 'duplicate') {
      const unique = new Set(fetchMock.mock.calls.map(([url]) => String(url)));
      expect(unique.size).toBe(calls);
      expect(calls).toBeLessThanOrEqual(Math.min(size*2,limit + MATCHING.searchAccessConcurrency));
      expect(fallback).toBeLessThanOrEqual(rows.length - limit);
      continue;
    }
    expect(calls).toBe(mode === 'warm' ? Math.min(limit,size*2-limit) : limit);
    const measured = mode === 'timeout' ? 0 : mode === 'warm' ? Math.min(size,limit) : limit/2;
    expect(fallback).toBe(rows.length - measured);
  }
});
