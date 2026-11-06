import { TripBaselineService } from '../../../maps/services/trip-baseline.service';
import { RouteProximityService } from '../../../maps/services/route-proximity.service';
import { Injectable, BadRequestException } from '@nestjs/common';
import { SettingsService } from '../../../settings/services/settings.service';
import { TripRoutingService } from '../../../maps/services/trip-routing.service';
import { PreviewTripRouteInput } from '../../dto/preview-trip-route.input';
import { TripRoutePreview } from '../../dto/trip-route-preview.dto';
import { buildTripSchedule } from '../../engines/trip-schedule.engine';
@Injectable()
export class TripPreviewService {
  constructor(
    private readonly settings: SettingsService,
    private readonly routing: TripRoutingService,
    private readonly baseline: TripBaselineService,
    private readonly proximity: RouteProximityService,
  ) {}
  async preview(userId: string, input: PreviewTripRouteInput): Promise<TripRoutePreview> {
    const settings = await this.settings.getAppSettings();
    const waypoints = input.waypoints ?? [];
    const departures =
      input.waypointDepartures === undefined
        ? waypoints.map(() => undefined)
        : input.waypointDepartures?.map((d) => (d === null ? undefined : d));
    if (!departures || departures.length !== waypoints.length)
      throw new BadRequestException('Số giờ rời phải khớp số điểm dừng nghỉ.');
    if (waypoints.length && !input.baselineRouteId)
      throw new BadRequestException('Vui lòng xác nhận tuyến trước khi thêm điểm nghỉ.');
    const reference = input.baselineRouteId
      ? await this.baseline.resolve(userId, input.baselineRouteId, input.origin, input.destination)
      : null;
    if (reference)
      await this.proximity.validateWaypoints(
        this.baseline.line(reference),
        waypoints,
        settings.maxWaypointDistanceMeters,
      );
    const route =
      reference && !waypoints.length
        ? this.baseline.asTripRoute(reference)
        : await this.routing.computeTripRoute(input.origin, input.destination, waypoints);
    return {
      ...route,
      ...buildTripSchedule(
        input.departureTime,
        route.legs.map((l) => l.durationSeconds),
        departures,
        settings.maxStopWaitMinutes,
      ),
      maxStopWaitMinutes: settings.maxStopWaitMinutes,
    };
  }
}
