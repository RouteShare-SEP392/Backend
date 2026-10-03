export const TRIP_LIFECYCLE_QUEUE = 'trip-lifecycle';

export const JOB_TRIP_DEPARTURE_REMINDER = 'TRIP_DEPARTURE_REMINDER';
export const JOB_TRIP_NO_SHOW_CHECK = 'TRIP_NO_SHOW_CHECK';

export interface TripDepartureReminderPayload {
  tripId: string;
  driverId: string;
}

export interface TripNoShowCheckPayload {
  tripId: string;
}
