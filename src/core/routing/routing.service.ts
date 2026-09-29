import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LatLngInput } from './dto/lat-lng.input';
import { ComputedRoute } from './dto/route-result.dto';

import { ComputedRoute, RoutePoint } from './dto/route-result.dto';



type RoutingProvider = 'goong' | 'mapbox' | 'osrm' | 'google' | 'auto';



interface GoogleRoutesResponse {

  routes?: Array<{

    distanceMeters?: number;

    duration?: string;

    polyline?: {

      geoJsonLinestring?: {

        coordinates?: [number, number][];

      };

    };

  }>;

}

interface GoongDirectionRoute {
  overview_polyline?: { points: string };
  legs?: GoongDirectionLeg[];
}

interface GoongDirectionResponse {
  routes?: GoongDirectionRoute[];
}

interface GoongDirectionResponse {
  routes?: Array<{
    legs?: Array<{
      distance?: { value?: number };
      duration?: { value?: number };
    }>;
    overview_polyline?: { points?: string };
  }>;
}



@Injectable()
export class RoutingService {
  private readonly logger = new Logger(RoutingService.name);
  private readonly goongApiKey: string;
  private readonly mapboxToken: string;

  private readonly goongApiKey: string;

  private readonly osrmBaseUrl: string;



  constructor(private readonly configService: ConfigService) {

    this.provider = this.configService.get<RoutingProvider>('ROUTING_PROVIDER', 'goong');

    this.googleApiKey = this.configService.get<string>('GOOGLE_MAPS_API_KEY', '');

    this.mapboxToken = this.configService.get<string>('MAPBOX_ACCESS_TOKEN', '');

    this.goongApiKey = this.configService.get<string>('GOONG_API_KEY', '');

    this.osrmBaseUrl = this.configService

      .get<string>('OSRM_BASE_URL', 'https://router.project-osrm.org')

      .replace(/\/$/, '');



    this.logger.log(`Routing provider: ${this.provider}`);

  }

  async computeRoute(origin: LatLngInput, destination: LatLngInput): Promise<ComputedRoute> {

    if (this.provider === 'goong') {

      return this.computeWithGoong(origin, destination);

    }



    if (this.provider === 'mapbox') {

      return this.computeWithMapbox(origin, destination);

    }

    if (this.mapboxToken) {
      const mapboxResult = await this.tryMapboxRoute(origin, destination);
      if (mapboxResult) return mapboxResult;
    }



    if (this.provider === 'google') {

      return this.computeWithGoogle(origin, destination);

    }



    // auto: Goong → OSRM fallback

    const goongRoute = await this.tryGoongRoute(origin, destination);

    if (goongRoute) return goongRoute;



    const osrmRoute = await this.tryOsrmRoute(origin, destination);

    if (osrmRoute) return osrmRoute;



    return this.buildStraightLineFallback(origin, destination);

  }



  private async computeWithGoong(

    origin: LatLngInput,

    destination: LatLngInput,

  ): Promise<ComputedRoute> {

    const route = await this.tryGoongRoute(origin, destination);

    return route ?? this.buildStraightLineFallback(origin, destination);

  }



  private async computeWithMapbox(

    origin: LatLngInput,

    destination: LatLngInput,

  ): Promise<ComputedRoute> {

    const route = await this.tryMapboxRoute(origin, destination);

    return route ?? this.buildStraightLineFallback(origin, destination);

  }



  private async computeWithGoogle(

    origin: LatLngInput,

    destination: LatLngInput,

  ): Promise<ComputedRoute> {

    const route = await this.tryGoogleRoute(origin, destination);

    return route ?? this.buildStraightLineFallback(origin, destination);

  }



  private async computeWithOsrm(

    origin: LatLngInput,

    destination: LatLngInput,

  ): Promise<ComputedRoute> {

    const route = await this.tryOsrmRoute(origin, destination);

    return route ?? this.buildStraightLineFallback(origin, destination);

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



  private async tryGoongRoute(
    origin: LatLngInput,
    destination: LatLngInput,
  ): Promise<ComputedRoute | null> {
    if (!this.goongApiKey) return null;

    const params = new URLSearchParams({
      origin: `${origin.latitude},${origin.longitude}`,
      destination: `${destination.latitude},${destination.longitude}`,
      vehicle: 'car',
      api_key: this.goongApiKey,
    });
    const url = `https://rsapi.goong.io/Direction?${params.toString()}`;

    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) {
        this.logger.warn(`Goong Direction error (${response.status})`);
        return null;
      }

      const data = (await response.json()) as GoongDirectionResponse;
      const route = data.routes?.[0];
      const leg = route?.legs?.[0];
      const encoded = route?.overview_polyline?.points;
      const polyline = encoded ? this.decodePolyline(encoded) : [];

      if (!route || polyline.length === 0) return null;

      return {
        distanceMeters: Math.round(
          leg?.distance?.value ?? this.estimateDistanceMeters(origin, destination),
        ),
        durationSeconds: Math.round(leg?.duration?.value ?? 0),
        polyline,
      };
    } catch (error: any) {
      this.logger.warn(`Goong Direction failed: ${error.message}`);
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



  private mapCoordinates(coordinates: [number, number][]): RoutePoint[] {

    return coordinates.map(([longitude, latitude]) => ({ latitude, longitude }));

  }



  /** Decode Google/Goong encoded polyline */
  private decodePolyline(encoded: string): RoutePoint[] {
    const points: RoutePoint[] = [];
    let index = 0;
    let lat = 0;
    let lng = 0;

    while (index < encoded.length) {
      let shift = 0;
      let result = 0;
      let byte: number;

      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);

      const deltaLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
      lat += deltaLat;

      shift = 0;
      result = 0;

      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);

      const deltaLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
      lng += deltaLng;

      points.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
    }

    return points;
  }



  private parseGoogleDuration(duration?: string): number {

    if (!duration) return 0;

    const match = duration.match(/(\d+)s/);

    return match ? parseInt(match[1], 10) : 0;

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
