import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { PlaceResult } from './dto/place-result.dto';
import {
  mergeTerritoryResults,
  reverseGeocodeVietnamTerritory,
} from './vietnam-territories';

/** Ho Chi Minh City — bias search toward south Vietnam */
const HCMC_LOCATION = '10.8231,106.6297';

interface MapboxContextItem {
  id: string;
  text: string;
  short_code?: string;
}

interface MapboxFeature {
  id: string;
  place_name: string;
  text: string;
  center: [number, number];
  context?: MapboxContextItem[];
}

interface MapboxGeocodeResponse {
  features: MapboxFeature[];
}

interface GoongCompound {
  commune?: string;
  district?: string;
  province?: string;
}

interface GoongPrediction {
  description: string;
  place_id: string;
  structured_formatting?: {
    main_text: string;
    secondary_text?: string;
  };
  compound?: GoongCompound;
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
      location?: { lat: number; lng: number };
    };
    compound?: GoongCompound;
  };
  status?: string;
}

interface GoongGeocodeResult {
  formatted_address: string;
  place_id: string;
  geometry?: {
    location?: { lat: number; lng: number };
  };
  compound?: GoongCompound;
  name?: string;
}

interface GoongGeocodeResponse {
  results?: GoongGeocodeResult[];
  status?: string;
}

@Injectable()
export class GeocodingService {
  private readonly logger = new Logger(GeocodingService.name);
  private readonly mapboxToken: string;
  private readonly goongApiKey: string;
  private readonly geocodingProvider: 'goong' | 'mapbox' | 'auto';
  private readonly placeDetailCache = new Map<string, PlaceResult>();

  constructor(private readonly configService: ConfigService) {
    this.mapboxToken = this.configService.get<string>('MAPBOX_ACCESS_TOKEN', '');
    this.goongApiKey = this.configService.get<string>('GOONG_API_KEY', '');
    this.geocodingProvider = this.resolveProvider(
      this.configService.get<string>('GEOCODING_PROVIDER', 'auto'),
    );

    if (this.geocodingProvider === 'goong' && !this.goongApiKey) {
      this.logger.warn('GEOCODING_PROVIDER=goong but GOONG_API_KEY is missing');
    }
    if (!this.goongApiKey && !this.mapboxToken) {
      this.logger.warn('No geocoding API key configured — search will return limited results');
    }

    this.logger.log(`Geocoding provider: ${this.activeProviderLabel()}`);
  }

  async searchPlaces(query: string, limit = 8): Promise<PlaceResult[]> {
    const trimmed = query.trim();
    if (trimmed.length < 2) return [];

    const max = Math.min(limit, 10);
    let results: PlaceResult[] = [];

    if (this.shouldUseGoong()) {
      results = await this.searchGoong(trimmed, max);
    }

    if (results.length === 0 && this.shouldUseMapbox()) {
      results = await this.searchMapbox(trimmed, max);
    }

    return mergeTerritoryResults(trimmed, results, max);
  }

  async reverseGeocode(latitude: number, longitude: number): Promise<PlaceResult | null> {
    const territory = reverseGeocodeVietnamTerritory(latitude, longitude);
    if (territory) return territory;

    if (this.shouldUseGoong()) {
      const goongResult = await this.reverseGeocodeGoong(latitude, longitude);
      if (goongResult) return goongResult;
    }

    if (this.shouldUseMapbox()) {
      return this.reverseGeocodeMapbox(latitude, longitude);
    }

    return null;
  }

  private resolveProvider(value: string): 'goong' | 'mapbox' | 'auto' {
    if (value === 'goong' || value === 'mapbox') return value;
    return 'auto';
  }

  private activeProviderLabel(): string {
    if (this.geocodingProvider === 'goong') return 'goong';
    if (this.geocodingProvider === 'mapbox') return 'mapbox';
    if (this.goongApiKey) return 'goong (auto)';
    if (this.mapboxToken) return 'mapbox (auto)';
    return 'none';
  }

  private shouldUseGoong(): boolean {
    if (!this.goongApiKey) return false;
    return this.geocodingProvider === 'goong' || this.geocodingProvider === 'auto';
  }

  private shouldUseMapbox(): boolean {
    if (!this.mapboxToken) return false;
    return this.geocodingProvider === 'mapbox' || this.geocodingProvider === 'auto';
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
        shortLabel: [result.name, district, city].filter(Boolean).join(', ') || result.formatted_address,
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

  private async searchMapbox(query: string, limit: number): Promise<PlaceResult[]> {
    const params = new URLSearchParams({
      access_token: this.mapboxToken,
      country: 'vn',
      limit: String(limit),
      proximity: '106.6297,10.8231',
      language: 'vi',
      types: 'address,poi,place,locality,neighborhood',
    });

    try {
      const data = await this.fetchMapbox<MapboxGeocodeResponse>(
        `/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?${params.toString()}`,
      );

      return (data.features ?? []).map((feature) => this.mapMapboxFeature(feature));
    } catch (error) {
      this.logger.warn(`Mapbox searchPlaces failed: ${(error as Error).message}`);
      return [];
    }
  }

  private async reverseGeocodeMapbox(
    latitude: number,
    longitude: number,
  ): Promise<PlaceResult | null> {
    const params = new URLSearchParams({
      access_token: this.mapboxToken,
      language: 'vi',
      types: 'address,poi,place,locality,neighborhood',
    });

    try {
      const data = await this.fetchMapbox<MapboxGeocodeResponse>(
        `/geocoding/v5/mapbox.places/${longitude},${latitude}.json?${params.toString()}`,
      );

      const feature = data.features?.[0];
      if (!feature) return null;

      return this.mapMapboxFeature(feature);
    } catch (error) {
      this.logger.warn(`Mapbox reverseGeocode failed: ${(error as Error).message}`);
      return null;
    }
  }

  private mapMapboxFeature(feature: MapboxFeature): PlaceResult {
    const [longitude, latitude] = feature.center;
    const { city, district } = this.parseMapboxContext(feature.context);
    const shortParts = [feature.text, district, city].filter(Boolean);
    const shortLabel = [...new Set(shortParts)].join(', ') || feature.place_name;

    return {
      placeId: feature.id,
      label: feature.place_name,
      shortLabel,
      latitude,
      longitude,
      city,
      district,
    };
  }

  private parseMapboxContext(
    context?: MapboxContextItem[],
  ): { city?: string; district?: string } {
    if (!context?.length) return {};

    const city =
      context.find((item) => item.id.startsWith('place.'))?.text ??
      context.find((item) => item.id.startsWith('region.'))?.text;

    const district =
      context.find((item) => item.id.startsWith('locality.'))?.text ??
      context.find((item) => item.id.startsWith('neighborhood.'))?.text ??
      context.find((item) => item.id.startsWith('district.'))?.text;

    return { city, district };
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

  private async fetchMapbox<T>(path: string): Promise<T> {
    const response = await fetch(`https://api.mapbox.com${path}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Mapbox error (${response.status}): ${body.slice(0, 200)}`);
    }

    return (await response.json()) as T;
  }
}
