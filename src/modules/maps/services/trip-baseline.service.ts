import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { RedisService } from '../../../core/redis/redis.service';
import { SettingsService } from '../../settings/services/settings.service';
import { RoutingService } from './routing.service';
import { RouteProximityService } from './route-proximity.service';
import { PrepareTripBaselineInput } from '../dto/prepare-trip-baseline.input';
import { TripBaselineRecord } from '../trip-baseline.types';
import { TripBaselineView } from '../dto/trip-baseline.dto';
import { ComputedTripRoute } from '../dto/route-result.dto';
import { LatLngInput } from '../dto/lat-lng.input';
import type { RouteLineString as LineString } from '../trip-baseline.types';

@Injectable()
export class TripBaselineService {
  constructor(
    private readonly redis: RedisService,
    private readonly routing: RoutingService,
    private readonly settings: SettingsService,
    private readonly proximity: RouteProximityService,
  ) {}
  line(record: TripBaselineRecord): LineString {
    return {
      type: 'LineString',
      coordinates: record.route.points.map((p) => [p.longitude, p.latitude]),
    };
  }
  private async load(userId: string, id: string): Promise<TripBaselineRecord> {
    let record: TripBaselineRecord | null;
    try {
      record = await this.redis.getJsonStrict<TripBaselineRecord>(`trip-baseline:${userId}`);
    } catch {
      throw new ServiceUnavailableException('Không thể tải tuyến đã xác nhận. Vui lòng thử lại.');
    }
    if (
      !record ||
      record.id !== id ||
      typeof record.expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(record.expiresAt)) ||
      Date.parse(record.expiresAt) <= Date.now()
    )
      throw new BadRequestException(
        'Tuyến tham chiếu đã hết hiệu lực. Vui lòng xác nhận lại tuyến.',
      );
    if (record.ownerId !== userId)
      throw new ForbiddenException('Bạn không có quyền sử dụng tuyến này.');
    if (
      !record.origin ||
      !record.destination ||
      ![record.origin, record.destination].every(
        (p) =>
          Number.isFinite(p.latitude) &&
          Number.isFinite(p.longitude) &&
          Math.abs(p.latitude) <= 90 &&
          Math.abs(p.longitude) <= 180,
      ) ||
      !Array.isArray(record.route?.points) ||
      record.route.points.length < 2 ||
      record.route.points.some(
        (p) =>
          !p ||
          !Number.isFinite(p.latitude) ||
          !Number.isFinite(p.longitude) ||
          Math.abs(p.latitude) > 90 ||
          Math.abs(p.longitude) > 180,
      ) ||
      !Number.isFinite(record.route.durationSeconds) ||
      record.route.durationSeconds <= 0 ||
      !Number.isFinite(record.route.distanceMeters) ||
      record.route.distanceMeters <= 0
    )
      throw new ServiceUnavailableException(
        'Dữ liệu tuyến không hợp lệ. Vui lòng xác nhận lại tuyến.',
      );
    return record;
  }
  async resolve(
    userId: string,
    id: string,
    origin: LatLngInput,
    destination: LatLngInput,
  ): Promise<TripBaselineRecord> {
    const record = await this.load(userId, id);
    if (
      record.origin.latitude !== origin.latitude ||
      record.origin.longitude !== origin.longitude ||
      record.destination.latitude !== destination.latitude ||
      record.destination.longitude !== destination.longitude
    )
      throw new BadRequestException(
        'Điểm xuất phát hoặc điểm đến đã thay đổi. Vui lòng xác nhận lại tuyến.',
      );
    return record;
  }
  private async view(record: TripBaselineRecord, limit: number): Promise<TripBaselineView> {
    try {
      const key = `trip-baseline-area:${record.ownerId}`;
      const cached = await this.redis.getJsonStrict<{baselineRouteId:string;limit:number;area:string}>(key);
      const hit=Boolean(cached&&cached.baselineRouteId===record.id&&cached.limit===limit&&typeof cached.area==='string');
      const area=hit?cached!.area:await this.proximity.buildAllowedArea(this.line(record),limit);
      // Một key corridor/user, tag id + limit ngăn dùng vùng của tuyến hoặc policy cũ.
      // Không ghi lại baseline: request cũ không khôi phục id đã bị thay thế.
      if(!hit)await this.redis.setJsonStrict(key,{baselineRouteId:record.id,limit,area},Math.max(1,Math.floor((Date.parse(record.expiresAt)-Date.now())/1000)));
      return {
        baselineRouteId: record.id,
        expiresAt: record.expiresAt,
        route: record.route,
        maxWaypointDistanceMeters: limit,
        allowedAreaGeoJson: area,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Không thể tải vùng chọn điểm nghỉ. Vui lòng thử lại.');
    }
  }
  async prepare(userId: string, input: PrepareTripBaselineInput): Promise<TripBaselineView> {
    const policy = await this.settings.getAppSettings();
    const route = await this.routing.computeRoute(input.origin, input.destination, true);
    if (!route.points || route.points.length < 2)
      throw new ServiceUnavailableException(
        'Không thể xác định tuyến di chuyển. Vui lòng thử lại.',
      );
    const record: TripBaselineRecord = {
      id: randomUUID(),
      ownerId: userId,
      origin: input.origin,
      destination: input.destination,
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
      route: { ...route, points: route.points },
    };
    try {
      await this.redis.setJsonStrict(`trip-baseline:${userId}`, record, 86400);
    } catch {
      throw new ServiceUnavailableException('Không thể lưu tuyến tham chiếu. Vui lòng thử lại.');
    }
    return this.view(record, policy.maxWaypointDistanceMeters);
  }
  asTripRoute(record: TripBaselineRecord): ComputedTripRoute {
    const r = record.route;
    return {
      ...r,
      legs: [
        {
          sequenceOrder: 0,
          distanceMeters: r.distanceMeters,
          durationSeconds: r.durationSeconds,
          polyline: r.polyline,
          points: r.points,
        },
      ],
    };
  }
  async getView(userId: string, id: string): Promise<TripBaselineView> {
    const record = await this.load(userId, id);
    const policy = await this.settings.getAppSettings();
    return this.view(record, policy.maxWaypointDistanceMeters);
  }
}
