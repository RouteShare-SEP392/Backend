import { decodePolyline } from "../utils/polyline";
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { RedisService } from "../../../core/redis/redis.service";
import { LatLngInput } from "../dto/lat-lng.input";
import { ComputedRoute } from "../dto/route-result.dto";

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

const ROUTE_CACHE_TTL = 86400; // 24 hours

@Injectable()
export class RoutingService {
  private readonly logger = new Logger(RoutingService.name);
  private readonly goongApiKey: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
  ) {
    this.goongApiKey = this.configService.get<string>("GOONG_API_KEY", "");
    if (!this.goongApiKey) {
      this.logger.warn(
        "Chưa cấu hình GOONG_API_KEY cho dịch vụ tính lộ trình.",
      );
    }
  }

  async computeRoute(
    origin: LatLngInput,
    destination: LatLngInput,
    exactCoordinates = false,
  ): Promise<ComputedRoute> {
    if (!this.goongApiKey) {
      throw new ServiceUnavailableException(
        "Chưa cấu hình dịch vụ lộ trình Goong. Vui lòng thử lại sau.",
      );
    }
    // Separate cache from legacy Mapbox/straight-line fallback entries.
    const cacheKey = exactCoordinates
      ? `route:goong:v3:${origin.latitude},${origin.longitude}:${destination.latitude},${destination.longitude}:car`
      : `route:goong:v2:${origin.latitude.toFixed(4)},${origin.longitude.toFixed(4)}:${destination.latitude.toFixed(4)},${destination.longitude.toFixed(4)}`;
    const cached = await this.redisService.getJson<ComputedRoute>(cacheKey);
    if (cached) {
      return cached;
    }

    let result: ComputedRoute | null = null;

    if (this.goongApiKey) {
      result = await this.tryGoongRoute(origin, destination);
    }

    if (!result) {
      throw new ServiceUnavailableException(
        "Không thể tính lộ trình bằng Goong. Vui lòng thử lại.",
      );
    }

    await this.redisService.setJson(cacheKey, result, ROUTE_CACHE_TTL);
    return result;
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
      const polyline = route.overview_polyline?.points ?? "";
      const decodedPoints = polyline ? this.decodePolyline(polyline) : [];
      if (
        decodedPoints.length < 2 ||
        !Number.isFinite(distanceMeters) ||
        distanceMeters <= 0 ||
        !Number.isFinite(durationSeconds) ||
        durationSeconds <= 0
      )
        return null;

      return {
        distanceMeters,
        distanceKm: Math.round((distanceMeters / 1000) * 10) / 10,
        durationSeconds,
        durationMinutes: Math.ceil(durationSeconds / 60),
        polyline,
        points: decodedPoints,
      };
    } catch {
      this.logger.warn("Không thể gọi dịch vụ lộ trình Goong.");
      return null;
    }
  }

  private decodePolyline(encoded: string) {
    return decodePolyline(encoded);
  }
}
