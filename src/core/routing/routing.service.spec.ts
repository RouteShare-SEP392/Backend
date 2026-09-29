import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { RoutingService } from './routing.service';

describe('RoutingService (Goong Maps)', () => {
  let service: RoutingService;

  const mockConfigService = {
    get: jest.fn((key: string, defaultValue?: any) => {
      if (key === 'GOONG_API_KEY') return 'test-goong-key';
      return defaultValue;
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RoutingService,
        { provide: ConfigService, useValue: mockConfigService },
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
  });

  it('should fallback to straight-line distance if Goong API fails', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Network error'));

    const origin = { latitude: 10.8411, longitude: 106.8099 };
    const destination = { latitude: 10.7769, longitude: 106.7009 };

    const result = await service.computeRoute(origin, destination);

    expect(result.distanceMeters).toBeGreaterThan(0);
    expect(result.durationSeconds).toBeGreaterThan(0);
    expect(result.polyline).toBeDefined();
  });

  it('should decode encoded polyline into array of lat/lng points', () => {
    const encoded = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
    const points = (service as any).decodePolyline(encoded);
    expect(points.length).toBeGreaterThan(1);
    expect(points[0]).toHaveProperty('latitude');
    expect(points[0]).toHaveProperty('longitude');
  });
});
