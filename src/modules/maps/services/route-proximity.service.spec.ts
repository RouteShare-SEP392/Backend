import { RouteProximityService } from './route-proximity.service';
const line = {
  type: 'LineString' as const,
  coordinates: [
    [106, 10],
    [107, 10],
  ],
};
const query = jest.fn();
const service = new RouteProximityService({ query } as any);
beforeEach(() => query.mockReset());
it('skips corridor checks at zero while still rejecting invalid coordinates', async () => {
  expect(await service.buildAllowedArea(line, 0)).toBe('');
  await service.validateWaypoints(line, [{ latitude: 40, longitude: 106 }], 0);
  await expect(service.validateWaypoints(line, [{ latitude: 91, longitude: 106 }], 0))
    .rejects.toThrow('Vị trí điểm dừng không hợp lệ');
  expect(query).not.toHaveBeenCalled();
});
it('validates five points in one parameterized query against the original line', async () => {
  query.mockResolvedValue(
    Array.from({ length: 5 }, (_, index) => ({ index, distance: 1000, valid: true })),
  );
  await service.validateWaypoints(line, Array(5).fill({ latitude: 10, longitude: 106.5 }), 1000);
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0][1][1]).toBe(1000);
});
it('rejects outside point with Vietnamese index, not SQL', async () => {
  query.mockResolvedValue([{ index: 0, distance: 1300, valid: false }]);
  await expect(
    service.validateWaypoints(line, [{ latitude: 11, longitude: 106 }], 1000),
  ).rejects.toThrow('Điểm dừng 1');
});
it('fails closed and masks database errors', async () => {
  query.mockRejectedValue(new Error('secret SQL'));
  await expect(
    service.validateWaypoints(line, [{ latitude: 11, longitude: 106 }], 1000),
  ).rejects.toThrow('Không thể kiểm tra');
});
it('rejects invalid geometry before SQL', async () => {
  await expect(
    service.validateWaypoints({ ...line, coordinates: [[106, 10]] }, [], 1000),
  ).rejects.toThrow();
  expect(query).not.toHaveBeenCalled();
});
it('returns a Polygon/MultiPolygon feature for the corridor', async () => {
  query.mockResolvedValue([
    {
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [106, 10],
              [106, 11],
              [107, 11],
              [106, 10],
            ],
          ],
        ],
      },
    },
  ]);
  expect(JSON.parse(await service.buildAllowedArea(line, 1000)).geometry.type).toBe('MultiPolygon');
});
