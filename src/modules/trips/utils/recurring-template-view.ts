import type { PreparedTrip } from "../services/publication/trip-publication.service";
import type { RecurringTemplateSnapshot } from "../entities/recurring-trip-template-change.entity";
import type {
  RecurringTripDraftView,
  RecurringTemplateRevisionView,
} from "../dto/recurring-template-draft.dto";

export function recurringTripDraft(
  prepared: PreparedTrip,
): RecurringTripDraftView {
  return {
    ...prepared.input,
    isInstantBooking: prepared.input.isInstantBooking ?? false,
    departureTime: new Date(prepared.input.departureTime),
    waypoints: (prepared.input.waypoints ?? []).map((stop) => ({
      ...stop,
      plannedDepartureTime: stop.plannedDepartureTime
        ? new Date(stop.plannedDepartureTime)
        : undefined,
    })),
  };
}

export function recurringTemplateRevision(
  snapshot: RecurringTemplateSnapshot,
): RecurringTemplateRevisionView {
  const { prepared, ...template } = snapshot;
  return {
    ...template,
    trip: recurringTripDraft(prepared),
    routePolyline: prepared.route.polyline,
    maxStopWaitMinutes: prepared.settings.maxStopWaitMinutes,
    maxWaypointDistanceMeters: prepared.settings.maxWaypointDistanceMeters,
  };
}
