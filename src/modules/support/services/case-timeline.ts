import { EntityManager } from "typeorm";
import { SupportTimelineEntry } from "../dto/support-case.dto";

// Recorded milestones only. Planned times are flagged so they are never read as something that happened.
const BOOKING_TIMELINE = `SELECT m.kind, m.at AS "occurredAt", m.planned, m.actor AS "actorRole", m.note
  FROM bookings b JOIN trips t ON t.id = b.trip_id
  CROSS JOIN LATERAL (VALUES
    (1, 'BOOKING_REQUESTED', b.requested_at, false, 'PASSENGER', NULL),
    (2, 'BOOKING_CONFIRMED', b.confirmed_at, false, NULL, NULL),
    (3, 'TRIP_STARTED', t.actual_started_at, false, 'DRIVER', NULL),
    (4, 'PICKUP_PLANNED', b.planned_pickup_time, true, NULL, b.pickup_label),
    (5, 'DRIVER_ARRIVED', b.arrived_at, false, 'DRIVER', NULL),
    (6, 'BOARD', (SELECT min(occurred_at) FROM booking_stop_events WHERE booking_id = b.id AND event_type = 'BOARD'), false, NULL, NULL),
    (7, 'BOOKING_CANCELLED', b.cancelled_at, false,
      CASE b.cancelled_by WHEN b.passenger_id THEN 'PASSENGER' WHEN t.driver_id THEN 'DRIVER' END,
      COALESCE(b.cancellation_explanation, b.cancellation_reason)),
    (8, 'DROPOFF_PLANNED', b.planned_dropoff_time, true, NULL, b.dropoff_label),
    (9, 'ALIGHT', (SELECT min(occurred_at) FROM booking_stop_events WHERE booking_id = b.id AND event_type = 'ALIGHT'), false, NULL, NULL),
    (10, 'TRIP_COMPLETED', CASE WHEN t.status = 'COMPLETED' THEN t.actual_completed_at END, false, NULL, NULL),
    (11, 'RECEIPT_CONFIRMED', b.receipt_confirmed_at, false, CASE b.receipt_confirmed_by WHEN b.passenger_id THEN 'PASSENGER' WHEN t.driver_id THEN 'DRIVER' END, NULL),
    (12, 'UNPAID_REPORTED', b.unpaid_reported_at, false, CASE b.unpaid_reported_by WHEN b.passenger_id THEN 'PASSENGER' WHEN t.driver_id THEN 'DRIVER' END, b.unpaid_report_note)
  ) m(position, kind, at, planned, actor, note)
  WHERE b.id = $1 AND m.at IS NOT NULL ORDER BY m.at, m.position`;

const TRIP_TIMELINE = `SELECT m.kind, m.at AS "occurredAt", m.planned, m.actor AS "actorRole", NULL AS note
  FROM trips t CROSS JOIN LATERAL (VALUES
    (1, 'DEPARTURE_PLANNED', t.departure_time, true, NULL),
    (2, 'TRIP_STARTED', t.actual_started_at, false, 'DRIVER'),
    (3, 'TRIP_COMPLETED', CASE WHEN t.status = 'COMPLETED' THEN t.actual_completed_at END, false, NULL)
  ) m(position, kind, at, planned, actor)
  WHERE t.id = $1 AND m.at IS NOT NULL ORDER BY m.at, m.position`;

export function readCaseTimeline(
  manager: EntityManager,
  subject: { bookingId: string | null; tripId: string | null },
): Promise<SupportTimelineEntry[]> {
  return subject.bookingId
    ? manager.query(BOOKING_TIMELINE, [subject.bookingId])
    : manager.query(TRIP_TIMELINE, [subject.tripId]);
}
