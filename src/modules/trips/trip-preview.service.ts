import { Injectable, BadRequestException } from "@nestjs/common";
import { SettingsService } from "../settings/settings.service";
import { TripRoutingService } from "../maps/trip-routing.service";
import { PreviewTripRouteInput } from "./dto/preview-trip-route.input";
import { TripRoutePreview } from "./dto/trip-route-preview.dto";
import { buildTripSchedule } from "./engines/trip-schedule.engine";
@Injectable()
export class TripPreviewService {
  constructor(
    private readonly settings: SettingsService,
    private readonly routing: TripRoutingService,
  ) {}
  async preview(input: PreviewTripRouteInput): Promise<TripRoutePreview> {
    const settings = await this.settings.getAppSettings();
    const waypoints = input.waypoints ?? [];
    const departures =
      input.waypointDepartures === undefined
        ? waypoints.map(() => undefined)
        : input.waypointDepartures?.map((d) => (d === null ? undefined : d));
    if (!departures || departures.length !== waypoints.length)
      throw new BadRequestException("Số giờ rời phải khớp số điểm dừng nghỉ.");
    const route = await this.routing.computeTripRoute(
      input.origin,
      input.destination,
      waypoints,
    );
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
