import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { GeocodingService } from './geocoding.service';
import { RedisService } from '../../../core/redis/redis.service';

describe('GeocodingService (Goong Maps Optimized)', () => {
  let service: GeocodingService;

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
        GeocodingService,
        { provide: ConfigService, useValue: mockConfigService },
        { provide: RedisService, useValue: mockRedisService },
      ],
    }).compile();

    service = module.get<GeocodingService>(GeocodingService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should search places via single Goong Autocomplete call (Lazy Detail)', async () => {
    const mockAutocomplete = {
      predictions: [
        {
          place_id: 'place_123',
          description: 'Đại học FPT, Khu Công Nghệ Cao, TP Thủ Đức, TP Hồ Chí Minh',
          compound: { province: 'Hồ Chí Minh', district: 'Thủ Đức' },
          structured_formatting: { main_text: 'Đại học FPT' },
        },
      ],
    };

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => mockAutocomplete,
    } as Response);

    const places = await service.searchPlaces('Đại học FPT', 5);

    // Only 1 fetch call to autocomplete, ZERO calls to place detail!
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(places).toHaveLength(1);
    expect(places[0].placeId).toBe('place_123');
    expect(places[0].label).toContain('Đại học FPT');
    expect(places[0].latitude).toBeUndefined();
    expect(places[0].longitude).toBeUndefined();

    // Verify it cached the autocomplete results in Redis
    expect(mockRedisService.setJson).toHaveBeenCalledWith(
      expect.stringContaining('geo:search:'),
      places,
      86400,
    );
  });

  it('should return cached search results without calling Goong API', async () => {
    const cachedItem = [
      {
        placeId: 'cached_123',
        label: 'Cached Place',
        shortLabel: 'Cached',
      },
    ];
    mockRedisService.getJson.mockResolvedValueOnce(cachedItem);

    const fetchSpy = jest.spyOn(global, 'fetch');
    const places = await service.searchPlaces('Đại học FPT', 5);

    expect(places).toEqual(cachedItem);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('should resolve place detail on-demand via getPlaceDetail', async () => {
    const mockDetail = {
      result: {
        place_id: 'place_123',
        name: 'Đại học FPT',
        formatted_address: 'Đại học FPT, Khu Công Nghệ Cao, TP Thủ Đức',
        geometry: { location: { lat: 10.8411, lng: 106.8099 } },
        compound: { province: 'Hồ Chí Minh', district: 'Thủ Đức' },
      },
    };

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => mockDetail,
    } as Response);

    const detail = await service.getPlaceDetail('place_123');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(detail).toBeDefined();
    expect(detail?.latitude).toBe(10.8411);
    expect(detail?.longitude).toBe(106.8099);
    expect(detail?.shortLabel).toContain('Đại học FPT');

    // Verify detail is cached in Redis for 7 days
    expect(mockRedisService.setJson).toHaveBeenCalledWith(
      'geo:detail:place_123',
      detail,
      7 * 86400,
    );
  });

  it('should resolve offline territory instantly without calling API', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const detail = await service.getPlaceDetail('vn-hoang-sa');

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(detail?.placeId).toBe('vn-hoang-sa');
    expect(detail?.latitude).toBe(16.833);
  });

  it('should return empty list when query is empty or less than 3 chars', async () => {
    const places1 = await service.searchPlaces('', 5);
    const places2 = await service.searchPlaces('ab', 5);
    expect(places1).toEqual([]);
    expect(places2).toEqual([]);
  });
});
