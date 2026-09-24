import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PlaceResult } from './dto/place-result.dto';
import {
  matchVietnamTerritorySearch,
  reverseGeocodeVietnamTerritory,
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

@Injectable()
export class GeocodingService {
  private readonly logger = new Logger(GeocodingService.name);
  private readonly goongApiKey: string;
  private readonly placeDetailCache = new Map<string, PlaceResult>();

  constructor(private readonly configService: ConfigService) {
    this.goongApiKey = this.configService.get<string>('GOONG_API_KEY', '');
    if (!this.goongApiKey) {
      this.logger.warn('GOONG_API_KEY is not configured. Geocoding will use offline territory fallback.');
    }
  }

  async searchPlaces(query: string, limit = 5): Promise<PlaceResult[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const normalizedLimit = Math.min(Math.max(limit, 1), 10);

    const territoryResults = matchVietnamTerritorySearch(trimmed);
    if (territoryResults.length > 0) {
      return territoryResults;
    }

    if (this.goongApiKey) {
      const goongResults = await this.searchGoong(trimmed, normalizedLimit);
      if (goongResults.length > 0) return goongResults;
    }

    return [];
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

      const settled = await Promise.allSettled(
        predictions.map((prediction) => this.resolveGoongPrediction(prediction)),
      );

      return settled
        .filter(
          (item): item is PromiseFulfilledResult<PlaceResult | null> =>
            item.status === 'fulfilled' && item.value !== null,
        )
        .map((item) => item.value as PlaceResult);
    } catch (error) {
      this.logger.warn(`Goong searchPlaces failed: ${(error as Error).message}`);
      return [];
    }
  }

  private async resolveGoongPrediction(
    prediction: GoongPrediction,
  ): Promise<PlaceResult | null> {
    const cached = this.placeDetailCache.get(prediction.place_id);
    if (cached) return cached;

    const params = new URLSearchParams({
      place_id: prediction.place_id,
      api_key: this.goongApiKey,
    });

    try {
      const data = await this.fetchGoong<GoongPlaceDetailResponse>(
        `/v2/place/detail?${params.toString()}`,
      );

      const location = data.result?.geometry?.location;
      if (!location) return null;

      const compound = data.result?.compound ?? prediction.compound;
      const city = compound?.province;
      const district = compound?.district ?? compound?.commune;
      const mainText = prediction.structured_formatting?.main_text;
      const shortLabel =
        [mainText, district, city].filter(Boolean).join(', ') ||
        data.result?.formatted_address ||
        prediction.description;

      const place: PlaceResult = {
        placeId: prediction.place_id,
        label: data.result?.formatted_address || prediction.description,
        shortLabel,
        latitude: location.lat,
        longitude: location.lng,
        city,
        district,
      };

      this.placeDetailCache.set(prediction.place_id, place);
      return place;
    } catch (error) {
      this.logger.warn(
        `Goong place detail failed for ${prediction.place_id}: ${(error as Error).message}`,
      );
      return null;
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
