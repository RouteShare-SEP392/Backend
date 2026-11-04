export const TRIP_LIFECYCLE_QUEUE = "trip-lifecycle";

export const JOB_TRIP_DEPARTURE_REMINDER = "TRIP_DEPARTURE_REMINDER";
export const JOB_TRIP_NO_SHOW_CHECK = "TRIP_NO_SHOW_CHECK";

export interface TripDepartureReminderPayload {
  revision?: number;
  departureTime?: string;
  tripId: string;
  driverId: string;
}

export interface TripNoShowCheckPayload {
  tripId: string;
}

export const JOB_TRIP_LIFECYCLE_RECOVERY = "TRIP_LIFECYCLE_RECOVERY";
export const TRIP_NO_SHOW_GRACE_MS = 15 * 60000;
