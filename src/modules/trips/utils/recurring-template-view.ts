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

function savedTime(value: unknown) {
  if (!(value instanceof Date) && typeof value !== "string") return;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : undefined;
}

export function recurringSchedulePoints({ input, schedule }: PreparedTrip) {
  const places = [input.origin, ...(input.waypoints ?? []), input.destination];
  if (!Array.isArray(schedule?.stops) || schedule.stops.length !== places.length) return;
  const byOrder = new Map(schedule.stops.map(stop => [stop?.sequenceOrder, stop]));
  if (!places.every((_, index) => byOrder.has(index))) return;
  return places.map(({ stopName, stopAddress }, sequenceOrder) => {
    const stop = byOrder.get(sequenceOrder);
    return {
      sequenceOrder,
      stopName,
      stopAddress,
      plannedArrivalTime: savedTime(stop?.plannedArrivalTime),
      plannedDepartureTime: savedTime(stop?.plannedDepartureTime),
    };
  });
}
