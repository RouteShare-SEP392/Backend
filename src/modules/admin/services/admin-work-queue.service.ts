import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { WALLET_AUDIT_ENTRIES, WALLET_AUDIT_EXCEPTION } from '../../driver-fees/wallet-audit-entries';
import { AdminWorkCount, AdminWorkItem, AdminWorkKind, AdminWorkQueue } from '../dto/work-queue.dto';

const PAGE_SIZE = 20;

const ROUTE = `(SELECT string_agg(s.stop_name, ' → ' ORDER BY s.sequence_order) FROM trip_stops s
  WHERE s.trip_id=t.id AND s.sequence_order IN (
    (SELECT min(sequence_order) FROM trip_stops WHERE trip_id=t.id),
    (SELECT max(sequence_order) FROM trip_stops WHERE trip_id=t.id)))`;

/**
 * Read-only projection of open work. rank: 2 urgent, 1 high, 0 normal. $1 is the signed-in admin.
 * Cases and reports held by another admin are left out: only their assignee can act on them.
 * Documents stay at normal rank and sort last so a review backlog cannot bury cases, trips and money.
 * Trips past the 15 minute no-show grace are closed by the lifecycle worker, so a trip that has
 * passengers and has not started is only listed during that window, or longer if the worker is down.
 */
const WORK = `
  SELECT 'SUPPORT_CASE' AS kind, c.id::text AS id,
    CASE WHEN c.priority > 0 THEN 2 WHEN c.queued_at < now() - interval '24 hours' THEN 1 ELSE 0 END AS rank,
    CASE WHEN c.status='ASSIGNED' THEN 'ASSIGNED_TO_ME' WHEN c.priority > 0 THEN 'PRIORITY_CASE' ELSE 'UNASSIGNED' END AS reason,
    c.issue_label AS title, u.full_name AS subject, coalesce(c.trip_id, b.trip_id) AS trip_id,
    NULL::text AS amount, c.queued_at AS since
  FROM support_cases c JOIN users u ON u.id=c.reporter_id LEFT JOIN bookings b ON b.id=c.booking_id
  WHERE c.status='QUEUED' OR (c.status='ASSIGNED' AND c.assigned_admin_id=$1)
  UNION ALL
  SELECT 'CONVERSATION_REPORT', r.id::text,
    CASE WHEN r.created_at < now() - interval '24 hours' THEN 1 ELSE 0 END,
    CASE WHEN r.assigned_admin_id IS NULL THEN 'UNASSIGNED' ELSE 'ASSIGNED_TO_ME' END,
    b.booking_code, u.full_name, b.trip_id, NULL, r.created_at
  FROM booking_incident_reports r JOIN users u ON u.id=r.reporter_id LEFT JOIN bookings b ON b.id=r.booking_id
  WHERE r.resolved_at IS NULL AND (r.assigned_admin_id IS NULL OR r.assigned_admin_id=$1)
  UNION ALL
  SELECT 'TRIP', t.id::text, 2, 'TRIP_NOT_STARTED', ${ROUTE}, u.full_name, t.id, NULL, t.departure_time
  FROM trips t JOIN users u ON u.id=t.driver_id
  WHERE t.status='PUBLISHED' AND t.departure_time < now() - interval '5 minutes'
    AND EXISTS (SELECT 1 FROM bookings b WHERE b.trip_id=t.id AND b.status='CONFIRMED')
  UNION ALL
  SELECT 'TRIP', t.id::text, 1, 'TRIP_NOT_FINISHED', ${ROUTE}, u.full_name, t.id, NULL, t.estimated_arrival_time
  FROM trips t JOIN users u ON u.id=t.driver_id
  WHERE t.status='IN_PROGRESS' AND t.estimated_arrival_time < now() - interval '1 hour'
  UNION ALL
  SELECT 'UNPAID_BOOKING', b.id::text, CASE WHEN b.unpaid_reported_at IS NOT NULL THEN 1 ELSE 0 END,
    CASE WHEN b.unpaid_reported_at IS NOT NULL THEN 'DRIVER_REPORTED_UNPAID' ELSE 'RECEIPT_UNCONFIRMED' END,
    b.booking_code, u.full_name, b.trip_id, b.total_amount::text, coalesce(b.unpaid_reported_at, b.completed_at)
  FROM bookings b JOIN users u ON u.id=b.passenger_id
  WHERE b.status='COMPLETED' AND b.fare_status='FINALIZED' AND b.total_amount > 0
    AND b.no_payment_reason IS NULL AND b.receipt_confirmed_at IS NULL
    AND (b.unpaid_reported_at IS NOT NULL OR b.completed_at < now() - interval '24 hours')
  UNION ALL
  SELECT 'WALLET', e.id, CASE WHEN e.status='CHECKOUT_UNAVAILABLE' THEN 0 ELSE 1 END,
    CASE e.status WHEN 'RECONCILIATION' THEN 'TRANSFER_MISMATCH' WHEN 'CHECKOUT_UNAVAILABLE' THEN 'CHECKOUT_UNAVAILABLE'
      WHEN 'FAILED' THEN 'WITHDRAWAL_NOT_REFUNDED' ELSE 'WITHDRAWAL_STALLED' END,
    e.code, u.full_name, NULL, e.amount, e.created_at
  FROM (SELECT * FROM (${WALLET_AUDIT_ENTRIES}) entries WHERE ${WALLET_AUDIT_EXCEPTION}) e
  LEFT JOIN users u ON u.id=e.driver_id
  WHERE e.status NOT IN ('QUEUED','PROCESSING') OR e.created_at < now() - interval '24 hours'
  UNION ALL
  SELECT 'DRIVER_DOCUMENT', d.id::text, 0,
    'DOCUMENT_PENDING', d.type::text, u.full_name, NULL, NULL, d.created_at
  FROM driver_verifications d JOIN driver_profiles p ON p.id=d.driver_profile_id JOIN users u ON u.id=p.user_id
  WHERE d.status='PENDING'
  UNION ALL
  SELECT 'VEHICLE_DOCUMENT', d.id::text, 0,
    'DOCUMENT_PENDING', v.plate_number, u.full_name, NULL, NULL, d.created_at
  FROM vehicle_verifications d JOIN vehicles v ON v.id=d.vehicle_id
  JOIN driver_profiles p ON p.id=v.driver_profile_id JOIN users u ON u.id=p.user_id
  WHERE d.status='PENDING'`;

@Injectable()
export class AdminWorkQueueService {
  constructor(private readonly db: DataSource) {}

  async list(actor: string, kind: AdminWorkKind | undefined | null, page: number): Promise<AdminWorkQueue> {
    if (!Number.isInteger(page) || page < 1 || page > 10000) throw new BadRequestException('Trang không hợp lệ.');
    return this.db.transaction('REPEATABLE READ', async (manager) => {
      const counts: AdminWorkCount[] = await manager.query(
        `SELECT kind, count(*)::int AS total, (count(*) FILTER (WHERE rank=2))::int AS urgent
         FROM (${WORK}) work GROUP BY kind ORDER BY kind`, [actor]);
      const items: AdminWorkItem[] = await manager.query(
        `SELECT id, kind, reason, title, subject, trip_id AS "tripId", amount, since,
           CASE rank WHEN 2 THEN 'URGENT' WHEN 1 THEN 'HIGH' ELSE 'NORMAL' END AS level
         FROM (${WORK}) work WHERE $2::text IS NULL OR kind=$2
         ORDER BY rank DESC, kind IN ('DRIVER_DOCUMENT','VEHICLE_DOCUMENT'), since, kind, id LIMIT ${PAGE_SIZE} OFFSET $3`,
        [actor, kind ?? null, (page - 1) * PAGE_SIZE]);
      const total = counts.reduce((sum, count) => sum + (!kind || count.kind === kind ? count.total : 0), 0);
      return { items, counts, total, page, pageSize: PAGE_SIZE };
    });
  }
}
