import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LatLngInput } from './dto/lat-lng.input';
import { ComputedRoute } from './dto/route-result.dto';

interface GoongDirectionLeg {
  distance: { text: string; value: number };
  duration: { text: string; value: number };
}

interface GoongDirectionRoute {
  overview_polyline?: { points: string };
  legs?: GoongDirectionLeg[];
}

interface GoongDirectionResponse {
  routes?: GoongDirectionRoute[];
}

@Injectable()
export class RoutingService {
  private readonly logger = new Logger(RoutingService.name);
  private readonly goongApiKey: string;
  private readonly mapboxToken: string;

  constructor(private readonly configService: ConfigService) {
    this.goongApiKey = this.configService.get<string>('GOONG_API_KEY', '');
    this.mapboxToken = this.configService.get<string>('MAPBOX_ACCESS_TOKEN', '');
    if (!this.goongApiKey && !this.mapboxToken) {
      this.logger.warn('Neither GOONG_API_KEY nor MAPBOX_ACCESS_TOKEN is configured. Routing will use straight-line fallback.');
    }
  }

  async computeRoute(origin: LatLngInput, destination: LatLngInput): Promise<ComputedRoute> {
    if (this.goongApiKey) {
      const goongResult = await this.tryGoongRoute(origin, destination);
      if (goongResult) return goongResult;
    }

    if (this.mapboxToken) {
      const mapboxResult = await this.tryMapboxRoute(origin, destination);
      if (mapboxResult) return mapboxResult;
    }

    return this.buildStraightLineFallback(origin, destination);
  }

  private async tryGoongRoute(
    origin: LatLngInput,
    destination: LatLngInput,
  ): Promise<ComputedRoute | null> {
    const originParam = `${origin.latitude},${origin.longitude}`;
    const destinationParam = `${destination.latitude},${destination.longitude}`;
    const url = `https://rsapi.goong.io/Direction?origin=${originParam}&destination=${destinationParam}&vehicle=car&api_key=${this.goongApiKey}`;

    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) {
        this.logger.warn(`Goong Direction HTTP ${response.status}`);
        return null;
      }

      const data = (await response.json()) as GoongDirectionResponse;
      const route = data.routes?.[0];
      const leg = route?.legs?.[0];

      if (!route || !leg) return null;

      const distanceMeters = leg.distance.value;
      const durationSeconds = leg.duration.value;
      const polyline = route.overview_polyline?.points ?? '';
      const decodedPoints = polyline ? this.decodePolyline(polyline) : [];

      return {
        distanceMeters,
        distanceKm: Math.round((distanceMeters / 1000) * 10) / 10,
        durationSeconds,
        durationMinutes: Math.ceil(durationSeconds / 60),
        polyline,
        points:
          decodedPoints.length > 0
            ? decodedPoints
            : [
                { latitude: origin.latitude, longitude: origin.longitude },
                { latitude: destination.latitude, longitude: destination.longitude },
              ],
      };
    } catch (error) {
      this.logger.warn(`Goong Direction API call failed: ${(error as Error).message}`);
      return null;
    }
  }

  private async tryMapboxRoute(
    origin: LatLngInput,
    destination: LatLngInput,
  ): Promise<ComputedRoute | null> {
    if (!this.mapboxToken) return null;

    const coords = `${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}`;
    const params = new URLSearchParams({
      geometries: 'geojson',
      overview: 'full',
      language: 'vi',
      access_token: this.mapboxToken,
    });
    const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${coords}?${params.toString()}`;

    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) {
        this.logger.warn(`Mapbox Directions HTTP ${response.status}`);
        return null;
      }

      const data = (await response.json()) as any;
      const route = data.routes?.[0];
      if (!route) return null;

      const distanceMeters = Math.round(
        route.distance ?? this.estimateDistanceMeters(origin, destination),
      );
      const durationSeconds = Math.round(route.duration ?? 0);
      const coordinates: [number, number][] = route.geometry?.coordinates ?? [];
      const points = coordinates.map(([longitude, latitude]) => ({ latitude, longitude }));

      return {
        distanceMeters,
        distanceKm: Math.round((distanceMeters / 1000) * 10) / 10,
        durationSeconds,
        durationMinutes: Math.ceil(durationSeconds / 60),
        polyline: '',
        points:
          points.length > 0
            ? points
            : [
                { latitude: origin.latitude, longitude: origin.longitude },
                { latitude: destination.latitude, longitude: destination.longitude },
              ],
      };
    } catch (error) {
      this.logger.warn(`Mapbox Directions failed: ${(error as Error).message}`);
      return null;
    }
  }

  private decodePolyline(encoded: string, precision = 5): { latitude: number; longitude: number }[] {
    let index = 0;
    let lat = 0;
    let lng = 0;
    const coordinates: { latitude: number; longitude: number }[] = [];
    const factor = Math.pow(10, precision);

    while (index < encoded.length) {
      let byte = null;
      let shift = 0;
      let result = 0;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      const latitudeChange = result & 1 ? ~(result >> 1) : result >> 1;

      shift = 0;
      result = 0;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      const longitudeChange = result & 1 ? ~(result >> 1) : result >> 1;

      lat += latitudeChange;
      lng += longitudeChange;

      coordinates.push({ latitude: lat / factor, longitude: lng / factor });
    }

    return coordinates;
  }

  private buildStraightLineFallback(origin: LatLngInput, destination: LatLngInput): ComputedRoute {
    const distanceMeters = this.estimateDistanceMeters(origin, destination);
    const durationSeconds = Math.round((distanceMeters / 1000 / 30) * 3600); // Giả định vận tốc 30 km/h

    return {
      distanceMeters,
      distanceKm: Math.round((distanceMeters / 1000) * 10) / 10,
      durationSeconds,
      durationMinutes: Math.ceil(durationSeconds / 60),
      polyline: '',
      points: [
        { latitude: origin.latitude, longitude: origin.longitude },
        { latitude: destination.latitude, longitude: destination.longitude },
      ],
    };
  }

  private estimateDistanceMeters(a: LatLngInput, b: LatLngInput): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const earthRadius = 6371000;
    const dLat = toRad(b.latitude - a.latitude);
    const dLng = toRad(b.longitude - a.longitude);
    const lat1 = toRad(a.latitude);
    const lat2 = toRad(b.latitude);
    const h =
      Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return Math.round(2 * earthRadius * Math.asin(Math.sqrt(h)));
  }
}
