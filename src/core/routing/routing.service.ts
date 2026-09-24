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

  constructor(private readonly configService: ConfigService) {
    this.goongApiKey = this.configService.get<string>('GOONG_API_KEY', '');
    if (!this.goongApiKey) {
      this.logger.warn('GOONG_API_KEY is not configured. Routing will use straight-line fallback.');
    }
  }

  async computeRoute(origin: LatLngInput, destination: LatLngInput): Promise<ComputedRoute> {
    if (this.goongApiKey) {
      const goongResult = await this.tryGoongRoute(origin, destination);
      if (goongResult) return goongResult;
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

      return {
        distanceMeters,
        distanceKm: Math.round((distanceMeters / 1000) * 10) / 10,
        durationSeconds,
        durationMinutes: Math.ceil(durationSeconds / 60),
        polyline,
        points: [
          { latitude: origin.latitude, longitude: origin.longitude },
          { latitude: destination.latitude, longitude: destination.longitude },
        ],
      };
    } catch (error) {
      this.logger.warn(`Goong Direction API call failed: ${(error as Error).message}`);
      return null;
    }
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
