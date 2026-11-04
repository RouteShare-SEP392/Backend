import { TripPreviewService } from './services/publication/trip-preview.service';
const route = {
  points: [
    { latitude: 10, longitude: 106 },
    { latitude: 11, longitude: 107 },
  ],
  legs: [{ durationSeconds: 1800 }],
  durationSeconds: 1800,
};
const input: any = {
  origin: route.points[0],
  destination: route.points[1],
  departureTime: new Date('2026-10-20T01:00:00Z'),
  waypoints: [{ latitude: 10.5, longitude: 106.5 }],
};
let settings: any, routing: any, baseline: any, spatial: any, service: any;
beforeEach(() => {
  settings = {
    getAppSettings: jest.fn(async () => ({
      maxStopWaitMinutes: 30,
      maxWaypointDistanceMeters: 500,
    })),
  };
  routing = {
    computeTripRoute: jest.fn(async () => ({
      ...route,
      legs: [{ durationSeconds: 900 }, { durationSeconds: 900 }],
    })),
  };
  baseline = {
    resolve: jest.fn(async () => ({ id: 'id', route })),
    line: jest.fn(() => ({
      type: 'LineString',
      coordinates: [
        [106, 10],
        [107, 11],
      ],
    })),
    asTripRoute: jest.fn(() => route),
  };
  spatial = { validateWaypoints: jest.fn(async () => {}) };
  service = new (TripPreviewService as any)(settings, routing, baseline, spatial);
});
it('rejects waypoints without a verified baseline before provider calls', async () => {
  await expect(service.preview('user', input)).rejects.toThrow('xác nhận');
  expect(routing.computeTripRoute).not.toHaveBeenCalled();
});
it('uses JWT user and current policy against the original line', async () => {
  await service.preview('user', { ...input, baselineRouteId: 'id' });
  expect(baseline.resolve).toHaveBeenCalledWith('user', 'id', input.origin, input.destination);
  expect(spatial.validateWaypoints.mock.calls[0][2]).toBe(500);
});
it('rejects outside points before requesting routing', async () => {
  spatial.validateWaypoints.mockRejectedValue(new Error('Điểm dừng 1 ngoài vùng'));
  await expect(service.preview('user', { ...input, baselineRouteId: 'id' })).rejects.toThrow(
    'ngoài vùng',
  );
  expect(routing.computeTripRoute).not.toHaveBeenCalled();
});
