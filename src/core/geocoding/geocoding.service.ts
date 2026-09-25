import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../redis/redis.service';
import { PlaceResult } from './dto/place-result.dto';
import {
  matchVietnamTerritorySearch,
  reverseGeocodeVietnamTerritory,
  findVietnamTerritoryById,
} from './vietnam-territories';

interface GoongCompound {
  district?: string;
  commune?: string;
  province?: string;
}

interface GoongPrediction {
  place_id: string;
  description: string;
  compound?: GoongCompound;
  structured_formatting?: {
    main_text?: string;
    secondary_text?: string;
  };
}

interface GoongAutocompleteResponse {
  predictions?: GoongPrediction[];
  status?: string;
}

interface GoongPlaceDetailResponse {
  result?: {
    place_id: string;
    formatted_address: string;
    name?: string;
    geometry?: {
      location?: {
        lat: number;
        lng: number;
      };
    };
    compound?: GoongCompound;
  };
  status?: string;
}

interface GoongGeocodeResponse {
  results?: Array<{
    place_id: string;
    formatted_address: string;
    name?: string;
    geometry?: {
      location?: {
        lat: number;
        lng: number;
      };
    };
    compound?: GoongCompound;
  }>;
  status?: string;
}

const HCMC_LOCATION = '10.8231,106.6297';
const SEARCH_CACHE_TTL = 86400; // 24 hours
const DETAIL_CACHE_TTL = 7 * 86400; // 7 days

@Injectable()
export class GeocodingService {
  private readonly logger = new Logger(GeocodingService.name);
  private readonly goongApiKey: string;
  private readonly placeDetailCache = new Map<string, PlaceResult>();

  constructor(
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
  ) {
    this.goongApiKey = this.configService.get<string>('GOONG_API_KEY', '');
    if (!this.goongApiKey) {
      this.logger.warn('GOONG_API_KEY is not configured. Geocoding will use offline territory fallback.');
    }
  }

  /**
   * Search places using Goong Autocomplete.
   * OPTIMIZATION: Only 1 request to /v2/place/autocomplete.
   * Does NOT call /v2/place/detail for every item. Coordinates are resolved lazily on selection.
   */
  async searchPlaces(query: string, limit = 5): Promise<PlaceResult[]> {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 3) return [];

    const normalizedLimit = Math.min(Math.max(limit, 1), 10);

    const territoryResults = matchVietnamTerritorySearch(trimmed);
    if (territoryResults.length > 0) {
      return territoryResults;
    }

    const cacheKey = `geo:search:${encodeURIComponent(trimmed.toLowerCase())}:${normalizedLimit}`;
    const cached = await this.redisService.getJson<PlaceResult[]>(cacheKey);
    if (cached && cached.length > 0) {
      return cached;
    }

    if (this.goongApiKey) {
      const goongResults = await this.searchGoong(trimmed, normalizedLimit);
      if (goongResults.length > 0) {
        await this.redisService.setJson(cacheKey, goongResults, SEARCH_CACHE_TTL);
        return goongResults;
      }
    }

    return [];
  }

  /**
   * Lazy resolve details (including lat/lng) for a specific place_id when selected by user.
   */
  async getPlaceDetail(placeId: string): Promise<PlaceResult | null> {
    const trimmedId = placeId.trim();
    if (!trimmedId) return null;

    // 1. Check offline territories
    const territory = findVietnamTerritoryById(trimmedId);
    if (territory) return territory;

    // 2. Check local memory cache
    const memoryCached = this.placeDetailCache.get(trimmedId);
    if (memoryCached) return memoryCached;

    // 3. Check Redis cache
    const redisKey = `geo:detail:${trimmedId}`;
    const redisCached = await this.redisService.getJson<PlaceResult>(redisKey);
    if (redisCached) {
      this.placeDetailCache.set(trimmedId, redisCached);
      return redisCached;
    }

    // 4. Fetch from Goong Place Detail API
    if (!this.goongApiKey) return null;

    const params = new URLSearchParams({
      place_id: trimmedId,
      api_key: this.goongApiKey,
    });

    try {
      const data = await this.fetchGoong<GoongPlaceDetailResponse>(
        `/v2/place/detail?${params.toString()}`,
      );

      const location = data.result?.geometry?.location;
      if (!location) return null;

      const compound = data.result?.compound;
      const city = compound?.province;
      const district = compound?.district ?? compound?.commune;
      const name = data.result?.name;
      const formattedAddress = data.result?.formatted_address || '';
      const shortLabel = [name, district, city].filter(Boolean).join(', ') || formattedAddress;

      const place: PlaceResult = {
        placeId: trimmedId,
        label: formattedAddress,
        shortLabel,
        latitude: location.lat,
        longitude: location.lng,
        city,
        district,
      };

      this.placeDetailCache.set(trimmedId, place);
      await this.redisService.setJson(redisKey, place, DETAIL_CACHE_TTL);
      return place;
    } catch (error) {
      this.logger.warn(`Goong place detail failed for ${trimmedId}: ${(error as Error).message}`);
      return null;
    }
  }

  async reverseGeocode(latitude: number, longitude: number): Promise<PlaceResult | null> {
    const territory = reverseGeocodeVietnamTerritory(latitude, longitude);
    if (territory) return territory;

    if (this.goongApiKey) {
      return this.reverseGeocodeGoong(latitude, longitude);
    }

    return null;
  }

  private async searchGoong(query: string, limit: number): Promise<PlaceResult[]> {
    const params = new URLSearchParams({
      input: query,
      location: HCMC_LOCATION,
      limit: String(limit),
      more_compound: 'true',
      api_key: this.goongApiKey,
    });

    try {
      const data = await this.fetchGoong<GoongAutocompleteResponse>(
        `/v2/place/autocomplete?${params.toString()}`,
      );

      const predictions = data.predictions ?? [];
      if (!predictions.length) return [];

      return predictions.map((prediction) => {
        const compound = prediction.compound;
        const city = compound?.province;
        const district = compound?.district ?? compound?.commune;
        const mainText = prediction.structured_formatting?.main_text;
        const shortLabel =
          [mainText, district, city].filter(Boolean).join(', ') ||
          prediction.description;

        return {
          placeId: prediction.place_id,
          label: prediction.description,
          shortLabel,
          city,
          district,
        };
      });
    } catch (error) {
      this.logger.warn(`Goong searchPlaces failed: ${(error as Error).message}`);
      return [];
    }
  }

  private async reverseGeocodeGoong(
    latitude: number,
    longitude: number,
  ): Promise<PlaceResult | null> {
    const params = new URLSearchParams({
      latlng: `${latitude},${longitude}`,
      api_key: this.goongApiKey,
    });

    try {
      const data = await this.fetchGoong<GoongGeocodeResponse>(
        `/Geocode?${params.toString()}`,
      );

      const result = data.results?.[0];
      if (!result?.geometry?.location) return null;

      const { lat, lng } = result.geometry.location;
      const city = result.compound?.province;
      const district = result.compound?.district ?? result.compound?.commune;

      return {
        placeId: result.place_id,
        label: result.formatted_address,
        shortLabel:
          [result.name, district, city].filter(Boolean).join(', ') || result.formatted_address,
        latitude: lat,
        longitude: lng,
        city,
        district,
      };
    } catch (error) {
      this.logger.warn(`Goong reverseGeocode failed: ${(error as Error).message}`);
      return null;
    }
  }

  private async fetchGoong<T>(path: string): Promise<T> {
    const response = await fetch(`https://rsapi.goong.io${path}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Goong error (${response.status}): ${body.slice(0, 200)}`);
    }

    return (await response.json()) as T;
  }
}
