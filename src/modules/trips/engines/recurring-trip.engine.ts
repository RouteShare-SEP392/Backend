import { BadRequestException } from "@nestjs/common";
import type { PreparedTrip } from "../services/publication/trip-publication.service";
import { tripHorizon } from "../utils/trip-horizon";
const DAY = 86400000;
export function recurringDates(
  weekdays: readonly number[],
  now = Date.now(),
): string[] {
  if (
    !weekdays.length ||
    new Set(weekdays).size !== weekdays.length ||
    weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)
  )
    throw new BadRequestException("Ngày lặp lại không hợp lệ.");
  const { start } = tripHorizon(now);
  return Array.from(
    { length: 7 },
    (_, i) => new Date(start + (i + 1) * DAY + 7 * 3600000),
  )
    .filter((d) => weekdays.includes(d.getUTCDay()))
    .map((d) => d.toISOString().slice(0, 10));
}
export function recurringDeparture(date: string, localTime: string): Date {
  const result = new Date(`${date}T${localTime}:00+07:00`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(localTime) ||
    !Number.isFinite(result.getTime()) ||
    new Date(result.getTime() + 7 * 3600000).toISOString().slice(0, 10) !== date
  )
    throw new BadRequestException("Ngày hoặc giờ khởi hành không hợp lệ.");
  return result;
}
export function rebasePreparedTrip(
  saved: PreparedTrip,
  departure: Date,
): PreparedTrip {
  const result = structuredClone(saved);
  const delta = departure.getTime() - new Date(saved.departureDate).getTime();
  const shift = (value: Date) => new Date(new Date(value).getTime() + delta);
  result.departureDate = new Date(departure);
  result.arrivalDate = shift(saved.arrivalDate);
  result.input.departureTime = new Date(departure);
  result.input.waypoints = saved.input.waypoints?.map((w) => ({
    ...w,
    plannedDepartureTime: w.plannedDepartureTime
      ? shift(w.plannedDepartureTime)
      : undefined,
  }));
  result.schedule.estimatedArrivalTime = shift(
    saved.schedule.estimatedArrivalTime,
  );
  result.schedule.stops = saved.schedule.stops.map((s) => ({
    ...s,
    plannedArrivalTime: shift(s.plannedArrivalTime),
    plannedDepartureTime: shift(s.plannedDepartureTime),
  }));
  return result;
}
