import { TripBaselineService } from './trip-baseline.service';
const origin = { latitude: 10, longitude: 106 },
  destination = { latitude: 11, longitude: 107 };
const route = {
  points: [origin, destination],
  distanceMeters: 10000,
  distanceKm: 10,
  durationSeconds: 600,
  durationMinutes: 10,
  polyline: 'route',
};
let record: any;
const areas=new Map<string,unknown>();
const redis = {
  getJsonStrict: jest.fn(async (key:string) => key.startsWith("trip-baseline-area:")?areas.get(key)??null:record??null),
  setJsonStrict: jest.fn(async (k, v, ttl) => {
    if (k.startsWith('trip-baseline:')) record = v;
    else areas.set(k,v);
  }),
};
const routing = { computeRoute: jest.fn(async () => route) };
const policy = { getAppSettings: jest.fn(async () => ({ maxWaypointDistanceMeters: 1000 })) };
const spatial = {
  buildAllowedArea: jest.fn(
    async () => '{"type":"Feature","geometry":{"type":"Polygon","coordinates":[]}}',
  ),
};
const service = new TripBaselineService(
  redis as any,
  routing as any,
  policy as any,
  spatial as any,
);
beforeEach(() => {
  record = undefined;areas.clear();
  jest.clearAllMocks();
});
it('stores one active draft per JWT user, preserving exact route for 24 hours', async () => {
  const view = await service.prepare('user', { origin, destination });
  expect(view.baselineRouteId).toBe(record.id);
  expect(redis.setJsonStrict.mock.calls[0][0]).toBe('trip-baseline:user');
  expect(redis.setJsonStrict.mock.calls[0][2]).toBe(86400);
  expect(Date.parse(view.expiresAt) - Date.now()).toBeLessThanOrEqual(86400000);
  expect(await service.resolve('user', view.baselineRouteId, origin, destination)).toEqual(record);
});
it('rejects ownership, reference replacement and endpoint mismatch', async () => {
  const view = await service.prepare('user', { origin, destination });
  await expect(
    service.resolve('other', view.baselineRouteId, origin, destination),
  ).rejects.toThrow();
  await expect(
    service.resolve('user', view.baselineRouteId, { ...origin, latitude: 10.1 }, destination),
  ).rejects.toThrow();
  await service.prepare('user', { origin, destination });
  await expect(service.resolve('user', view.baselineRouteId, origin, destination)).rejects.toThrow(
    'xác nhận lại',
  );
});
it('expires without extending a draft during policy refresh', async () => {
  const view = await service.prepare('user', { origin, destination });
  const expiry = record.expiresAt;
  await service.getView('user', view.baselineRouteId);
  expect(record.expiresAt).toBe(expiry);
  record.expiresAt = new Date(Date.now() - 1).toISOString();
  await expect(service.getView('user', view.baselineRouteId)).rejects.toThrow('xác nhận lại');
});
it('masks Redis errors and does not create fake routes', async () => {
  redis.getJsonStrict.mockRejectedValueOnce(new Error('secret'));
  await expect(service.getView('user', 'missing')).rejects.toThrow('Không thể tải');
});

it('rejects corrupt cached coordinates with a masked error', async () => {
  const view = await service.prepare('user', { origin, destination });
  record.origin = null;
  record.route.points = [null, destination];
  await expect(service.getView('user', view.baselineRouteId)).rejects.toThrow(
    'Dữ liệu tuyến không hợp lệ',
  );
});

it('bounds corridor cache to one key per owner across repeated preparations',async()=>{
 await service.prepare('user',{origin,destination});await service.prepare('user',{origin,destination});
 const keys=redis.setJsonStrict.mock.calls.map(call=>call[0]).filter(key=>key.startsWith('trip-baseline-area:'));
 expect(new Set(keys)).toEqual(new Set(['trip-baseline-area:user']));
});

it('reuses a tagged corridor when policy and reference are unchanged',async()=>{
 const view=await service.prepare('user',{origin,destination});const calls=spatial.buildAllowedArea.mock.calls.length;
 await service.getView('user',view.baselineRouteId);expect(spatial.buildAllowedArea).toHaveBeenCalledTimes(calls);
});
