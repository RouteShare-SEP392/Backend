import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { RoutingService } from './routing.service';
import { RedisService } from '../../core/redis/redis.service';

describe('RoutingService (Goong Maps)', () => {
  let service: RoutingService;

  const mockConfigService = {
    get: jest.fn((key: string, defaultValue?: any) => {
      if (key === 'GOONG_API_KEY') return 'test-goong-key';
      return defaultValue;
    }),
  };

  const mockRedisService = {
    getJson: jest.fn(),
    setJson: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockRedisService.getJson.mockResolvedValue(null);
    mockRedisService.setJson.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RoutingService,
        { provide: ConfigService, useValue: mockConfigService },
        { provide: RedisService, useValue: mockRedisService },
      ],
    }).compile();

    service = module.get<RoutingService>(RoutingService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should return cached route if available in Redis without calling API', async () => {
    const cachedRoute = {
      distanceMeters: 18500,
      distanceKm: 18.5,
      durationSeconds: 2100,
      durationMinutes: 35,
      polyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@',
      points: [
        { latitude: 10.8411, longitude: 106.8099 },
        { latitude: 10.7769, longitude: 106.7009 },
      ],
    };
    mockRedisService.getJson.mockResolvedValueOnce(cachedRoute);

    const fetchSpy = jest.spyOn(global, 'fetch');
    const origin = { latitude: 10.8411, longitude: 106.8099 };
    const destination = { latitude: 10.7769, longitude: 106.7009 };

    const result = await service.computeRoute(origin, destination);

    expect(result).toEqual(cachedRoute);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('should call Goong Direction API and parse distance, duration, and polyline points', async () => {
    const mockGoongResponse = {
      routes: [
        {
          overview_polyline: {
            points: '_p~iF~ps|U_ulLnnqC_mqNvxq`@',
          },
          legs: [
            {
              distance: { text: '18.5 km', value: 18500 },
              duration: { text: '35 mins', value: 2100 },
            },
          ],
        },
      ],
    };

    jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => mockGoongResponse,
    } as Response);

    const origin = { latitude: 10.8411, longitude: 106.8099 };
    const destination = { latitude: 10.7769, longitude: 106.7009 };

    const result = await service.computeRoute(origin, destination);

    expect(result.distanceMeters).toBe(18500);
    expect(result.durationSeconds).toBe(2100);
    expect(result.distanceKm).toBe(18.5);
    expect(result.durationMinutes).toBe(35);
    expect(result.polyline).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(mockRedisService.setJson).toHaveBeenCalledWith(
      expect.stringContaining('route:10.8411,106.8099:10.7769,106.7009'),
      result,
      86400,
    );
  });

  it('should fallback to straight-line distance if Goong API fails', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Network error'));

    const origin = { latitude: 10.8411, longitude: 106.8099 };
    const destination = { latitude: 10.7769, longitude: 106.7009 };

    const result = await service.computeRoute(origin, destination);

    expect(result.distanceMeters).toBeGreaterThan(0);
    expect(result.durationSeconds).toBeGreaterThan(0);
    expect(result.polyline).toBeDefined();
    expect(result.polyline.length).toBeGreaterThan(0);
  });

  it('should encode points into a valid polyline and decode back', () => {
    const points = [
      { latitude: 10.8411, longitude: 106.8099 },
      { latitude: 10.7769, longitude: 106.7009 },
    ];
    const encoded = (service as any).encodePolyline(points);
    expect(typeof encoded).toBe('string');
    expect(encoded.length).toBeGreaterThan(0);

    const decoded = (service as any).decodePolyline(encoded);
    expect(decoded.length).toBe(2);
    expect(decoded[0].latitude).toBeCloseTo(10.8411, 4);
    expect(decoded[0].longitude).toBeCloseTo(106.8099, 4);
    expect(decoded[1].latitude).toBeCloseTo(10.7769, 4);
    expect(decoded[1].longitude).toBeCloseTo(106.7009, 4);
  });

  it('should decode encoded polyline into array of lat/lng points', () => {
    const encoded = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
    const points = (service as any).decodePolyline(encoded);
    expect(points.length).toBeGreaterThan(1);
    expect(points[0]).toHaveProperty('latitude');
    expect(points[0]).toHaveProperty('longitude');
  });
});
