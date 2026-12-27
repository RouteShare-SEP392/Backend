import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { RoutingService } from "./routing.service";
import { LatLngInput } from "../dto/lat-lng.input";
import { ComputedTripRoute, RouteLegData } from "../dto/route-result.dto";
import { encodePolyline } from "../utils/polyline";
export const MAX_TRIP_WAYPOINTS = 5;
@Injectable()
export class TripRoutingService {
  constructor(private readonly routing: RoutingService) {}
  async computeTripRoute(
    origin: LatLngInput,
    destination: LatLngInput,
    waypoints: readonly LatLngInput[] = [],
  ): Promise<ComputedTripRoute> {
    if (!Array.isArray(waypoints) || waypoints.length > MAX_TRIP_WAYPOINTS)
      throw new BadRequestException(
        "Mỗi chuyến chỉ được thêm tối đa 5 điểm dừng.",
      );
    const stops = [origin, ...waypoints, destination];
    for (let i = 0; i < stops.length; i++) {
      const p = stops[i];
      if (
        !p ||
        !Number.isFinite(p.latitude) ||
        !Number.isFinite(p.longitude) ||
        Math.abs(p.latitude) > 90 ||
        Math.abs(p.longitude) > 180
      )
        throw new BadRequestException("Tọa độ điểm dừng không hợp lệ.");
      if (
        i > 0 &&
        p.latitude === stops[i - 1].latitude &&
        p.longitude === stops[i - 1].longitude
      )
        throw new BadRequestException(
          "Hai điểm liên tiếp không được trùng nhau.",
        );
    }
    let legs: RouteLegData[];
    if (waypoints.length) {
      legs = await this.routing.computeOrderedLegs(stops);
    } else {
      const {
        distanceMeters,
        durationSeconds,
        polyline,
        points = [],
      } = await this.routing.computeRoute(origin, destination, true);
      legs = [
        { sequenceOrder: 0, distanceMeters, durationSeconds, polyline, points },
      ];
    }
    for (const route of legs) {
      if (
        !route.points ||
        route.points.length < 2 ||
        !Number.isFinite(route.distanceMeters) ||
        route.distanceMeters <= 0 ||
        !Number.isFinite(route.durationSeconds) ||
        route.durationSeconds <= 0 ||
        route.points.some(
          (p) =>
            !Number.isFinite(p.latitude) ||
            !Number.isFinite(p.longitude) ||
            Math.abs(p.latitude) > 90 ||
            Math.abs(p.longitude) > 180,
        )
      )
        throw new ServiceUnavailableException(
          "Không thể tính lộ trình qua điểm dừng. Vui lòng thử lại.",
        );
    }
    const points: LatLngInput[] = [];
    for (const leg of legs) {
      const first = leg.points[0],
        last = points.at(-1);
      points.push(
        ...(last &&
        last.latitude === first.latitude &&
        last.longitude === first.longitude
          ? leg.points.slice(1)
          : leg.points),
      );
    }
    const distanceMeters = legs.reduce(
        (sum, leg) => sum + leg.distanceMeters,
        0,
      ),
      durationSeconds = legs.reduce((sum, leg) => sum + leg.durationSeconds, 0);
    return {
      legs,
      points,
      polyline: encodePolyline(points),
      distanceMeters,
      distanceKm: distanceMeters / 1000,
      durationSeconds,
      durationMinutes: Math.ceil(durationSeconds / 60),
    };
  }
}
