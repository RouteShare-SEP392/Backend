import { decodePolyline, encodePolyline } from "../utils/polyline";
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { RedisService } from "../../../core/redis/redis.service";
import { LatLngInput } from "../dto/lat-lng.input";
import { ComputedRoute, RouteLegData } from "../dto/route-result.dto";

interface GoongDirectionStep {
  polyline?: { points: string };
}

interface GoongDirectionLeg {
  distance: { text: string; value: number };
  duration: { text: string; value: number };
  steps?: GoongDirectionStep[];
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
      ? `route:goong:v4:${origin.latitude},${origin.longitude}:${destination.latitude},${destination.longitude}:car`
      : `route:goong:v4:${origin.latitude.toFixed(4)},${origin.longitude.toFixed(4)}:${destination.latitude.toFixed(4)},${destination.longitude.toFixed(4)}`;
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

  async computeOrderedLegs(
    stops: readonly LatLngInput[],
  ): Promise<RouteLegData[]> {
    const coordinates = stops.map((p) => p.latitude + "," + p.longitude);
    const key = "route:goong:ordered:v1:car:" + coordinates.join(";");
    const cached = await this.redisService.getJson<RouteLegData[]>(key);
    if (cached?.length === stops.length - 1) return cached;
    if (!this.goongApiKey)
      throw new ServiceUnavailableException("Chưa cấu hình dịch vụ lộ trình.");
    const query = new URLSearchParams({
      origin: coordinates[0],
      destination: coordinates.slice(1).join(";"),
      vehicle: "car",
      api_key: this.goongApiKey,
    });
    let result: RouteLegData[];
    try {
      const response = await fetch(
        "https://rsapi.goong.io/Direction?" + query,
        { signal: AbortSignal.timeout(15000) },
      );
      if (!response.ok) throw new Error();
      const data: GoongDirectionResponse = await response.json();
      const legs = data.routes?.[0]?.legs;
      if (!Array.isArray(legs) || legs.length !== stops.length - 1)
        throw new Error();
      result = legs.map((leg, sequenceOrder) => {
        const distanceMeters = leg.distance.value;
        const durationSeconds = leg.duration.value;
        if (
          !Number.isFinite(distanceMeters) ||
          distanceMeters <= 0 ||
          !Number.isFinite(durationSeconds) ||
          durationSeconds <= 0 ||
          !leg.steps?.length ||
          leg.steps.some((step) => !step.polyline?.points)
        )
          throw new Error();
        const points = this.mergeStepPolylines(leg);
        if (points.length < 2) throw new Error();
        return {
          sequenceOrder,
          distanceMeters,
          durationSeconds,
          points,
          polyline: encodePolyline(points),
        };
      });
    } catch {
      throw new ServiceUnavailableException(
        "Không thể tính lộ trình qua điểm dừng. Vui lòng thử lại.",
      );
    }
    await this.redisService.setJson(key, result, ROUTE_CACHE_TTL);
    return result;
  }

  private async tryGoongRoute(
    origin: LatLngInput,
    destination: LatLngInput,
  ): Promise<ComputedRoute | null> {
    const originParam = `${origin.latitude},${origin.longitude}`;
    const destinationParam = `${destination.latitude},${destination.longitude}`;
    const query = `origin=${originParam}&destination=${destinationParam}&vehicle=car&api_key=${this.goongApiKey}`;
    // Log only the endpoint path: the full URL carries the Goong api_key.
    const endpoints = ["/v2/direction", "/Direction"];

    try {
      let data: GoongDirectionResponse | null = null;
      for (const endpoint of endpoints) {
        const url = `https://rsapi.goong.io${endpoint}?${query}`;
        try {
          const response = await fetch(url, {
            signal: AbortSignal.timeout(15000),
          });
          if (!response.ok) {
            this.logger.warn(
              `Goong Direction HTTP ${response.status} (${endpoint})`,
            );
            continue;
          }
          const parsed = (await response.json()) as GoongDirectionResponse;
          if (parsed.routes?.[0]?.legs?.[0]) {
            data = parsed;
            break;
          }
        } catch (err: any) {
          this.logger.warn(
            `Goong Direction request failed (${endpoint}): ${err?.message ?? err}`,
          );
        }
      }
      if (!data) return null;

      const route = data.routes?.[0];
      const leg = route?.legs?.[0];

      if (!route || !leg) return null;

      const distanceMeters = leg.distance.value;
      const durationSeconds = leg.duration.value;
      const polyline = route.overview_polyline?.points ?? "";
      const stepPoints = this.mergeStepPolylines(leg);
      const decodedPoints =
        stepPoints.length >= 2
          ? stepPoints
          : polyline
            ? this.decodePolyline(polyline)
            : [];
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

  /** Step polylines follow roads; overview alone cuts corners when zoomed in. */
  private mergeStepPolylines(leg: GoongDirectionLeg) {
    const merged: { latitude: number; longitude: number }[] = [];
    for (const step of leg.steps ?? []) {
      const encoded = step.polyline?.points;
      if (!encoded) continue;
      for (const point of this.decodePolyline(encoded)) {
        const last = merged[merged.length - 1];
        if (
          last &&
          Math.abs(last.latitude - point.latitude) < 1e-7 &&
          Math.abs(last.longitude - point.longitude) < 1e-7
        ) {
          continue;
        }
        merged.push(point);
      }
    }
    return merged;
  }
}
