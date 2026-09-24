import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { GeocodingService } from './geocoding.service';

describe('GeocodingService (Goong Maps)', () => {
  let service: GeocodingService;

  const mockConfigService = {
    get: jest.fn((key: string, defaultValue?: any) => {
      if (key === 'GOONG_API_KEY') return 'test-goong-key';
      return defaultValue;
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GeocodingService,
        { provide: ConfigService, useValue: mockConfigService },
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

  it('should search places via Goong Autocomplete and Detail', async () => {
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

    const mockDetail = {
      result: {
        place_id: 'place_123',
        formatted_address: 'Đại học FPT, Khu Công Nghệ Cao, TP Thủ Đức, TP Hồ Chí Minh',
        geometry: { location: { lat: 10.8411, lng: 106.8099 } },
        compound: { province: 'Hồ Chí Minh', district: 'Thủ Đức' },
      },
    };

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => mockAutocomplete,
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => mockDetail,
      } as Response);

    const places = await service.searchPlaces('FPT', 5);

    expect(places).toHaveLength(1);
    expect(places[0].placeId).toBe('place_123');
    expect(places[0].latitude).toBe(10.8411);
    expect(places[0].longitude).toBe(106.8099);
  });

  it('should return empty list when query is empty', async () => {
    const places = await service.searchPlaces('', 5);
    expect(places).toEqual([]);
  });
});
