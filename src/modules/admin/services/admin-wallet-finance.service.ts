import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { walletReconciliationCode } from '../../wallets/wallet-reconciliation-code';

@Injectable()
export class AdminWalletFinanceService {
  constructor(private readonly db: DataSource) {}

  overview(days: number, weekly: boolean) {
    if (days < 1 || days > 90) throw new BadRequestException('Khoảng báo cáo không hợp lệ.');
    return this.db.query(`
      WITH bounds AS (
        SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + 1 AS ending
      ), movements AS (
        SELECT created_at, due_vnd AS accrued, 0::bigint AS collected,
          0::bigint AS deposit, 0::bigint AS withdrawal, 0::numeric AS passenger_paid
        FROM driver_wallet_fee_receivables f
        WHERE NOT EXISTS (SELECT 1 FROM booking_wallet_settlements s WHERE s.booking_id=f.booking_id)
        UNION ALL
        SELECT created_at, platform_credit_vnd, platform_credit_vnd, 0::bigint, 0::bigint, 0::numeric
        FROM booking_wallet_settlements
        UNION ALL
        SELECT receipt_confirmed_at, 0, 0, 0, 0, receipt_confirmed_amount
        FROM bookings
        WHERE receipt_confirmed_at IS NOT NULL AND receipt_confirmed_amount IS NOT NULL
        UNION ALL
        SELECT created_at, 0,
          CASE WHEN operation_id LIKE 'booking-fee:%' OR operation_id LIKE 'topup-fee:%'
            THEN -available_delta_vnd ELSE 0 END,
          CASE WHEN operation_id LIKE 'topup:%' THEN available_delta_vnd ELSE 0 END,
           CASE WHEN operation_id LIKE 'withdrawal-settle:%' AND available_delta_vnd = 0
             THEN -held_delta_vnd ELSE 0 END, 0::numeric
        FROM driver_wallet_journal j
        WHERE (operation_id LIKE 'topup:%' OR operation_id LIKE 'withdrawal-settle:%')
          OR ((operation_id LIKE 'booking-fee:%' OR operation_id LIKE 'topup-fee:%')
            AND NOT EXISTS (SELECT 1 FROM booking_wallet_settlements s WHERE s.booking_id=j.booking_id))
      ), daily AS (
        SELECT (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
          sum(accrued) AS accrued, sum(collected) AS collected,
          sum(deposit) AS deposit, sum(withdrawal) AS withdrawal, sum(passenger_paid) AS passenger_paid
        FROM movements, bounds
        WHERE created_at < (ending::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
        GROUP BY 1
      ), periods AS (
        SELECT date_trunc($2::text, d)::date AS start, min(d)::date AS first, max(d)::date AS last
        FROM bounds, generate_series((ending - $1::int)::timestamp, (ending - 1)::timestamp, interval '1 day') AS days(d)
        GROUP BY 1
      )
      SELECT p.first::text AS date, p.last::text AS "endDate",
        coalesce(sum(d.accrued), 0)::text AS accrued,
        coalesce(sum(d.collected), 0)::text AS collected,
        coalesce(sum(d.deposit), 0)::text AS deposits,
        coalesce(sum(d.withdrawal), 0)::text AS withdrawals,
        coalesce(sum(d.passenger_paid), 0)::text AS "passengerPaid",
        (SELECT coalesce(sum(accrued - collected), 0)::text FROM daily WHERE day <= p.last) AS outstanding
      FROM periods p LEFT JOIN daily d ON d.day BETWEEN p.first AND p.last
      GROUP BY p.first, p.last ORDER BY p.first
    `, [days, weekly ? 'week' : 'day']);
  }

  trips(days: number, page: number) {
    this.validatePage(page);
    if (days < 1 || days > 90) throw new BadRequestException('Khoảng báo cáo không hợp lệ.');
    return this.db.query(`
      WITH period AS (
        SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + 1 AS end_day
      ), paged_trips AS (
        SELECT t.id, t.departure_time, t.driver_id FROM trips t CROSS JOIN period
        WHERE t.departure_time >= ((end_day - $1::int)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
          AND t.departure_time < (end_day::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
          AND EXISTS (SELECT 1 FROM bookings b WHERE b.trip_id = t.id AND b.fare_status = 'FINALIZED' AND b.status = 'COMPLETED')
        ORDER BY t.departure_time DESC, t.id DESC LIMIT 21 OFFSET $2
      )
      SELECT t.id AS "tripId", t.departure_time AS "departureTime", u.full_name AS "driverName",
        (SELECT stop_name FROM trip_stops WHERE trip_id=t.id ORDER BY sequence_order LIMIT 1) AS origin,
        (SELECT stop_name FROM trip_stops WHERE trip_id=t.id ORDER BY sequence_order DESC LIMIT 1) AS destination,
        count(*)::int AS "bookingCount",
        count(*) FILTER (WHERE b.receipt_confirmed_at IS NULL AND b.total_amount > 0)::int AS "unpaidCount",
        sum(b.receipt_confirmed_amount) FILTER (WHERE b.receipt_confirmed_at IS NOT NULL)::text AS "passengerPaid",
        coalesce(sum(coalesce(s.platform_credit_vnd, f.collected_vnd)), 0)::text AS "platformCollected"
      FROM paged_trips t JOIN users u ON u.id=t.driver_id
      JOIN bookings b ON b.trip_id=t.id AND b.fare_status='FINALIZED' AND b.status='COMPLETED'
      LEFT JOIN booking_wallet_settlements s ON s.booking_id=b.id AND s.driver_id=t.driver_id
      LEFT JOIN driver_wallet_fee_receivables f ON f.booking_id=b.id AND f.driver_id=t.driver_id
      GROUP BY t.id, t.departure_time, u.full_name ORDER BY t.departure_time DESC, t.id DESC
    `, [days, (page - 1) * 20]);
  }

  tripBookings(tripId: string, page: number) {
    this.validatePage(page);
    return this.db.query(`
      SELECT b.id AS "bookingId", b.booking_code AS "bookingCode", u.full_name AS "passengerName",
        b.total_amount::text AS fare,
        CASE WHEN b.receipt_confirmed_at IS NOT NULL THEN b.receipt_confirmed_amount::text END AS "passengerPaid",
        b.receipt_method AS "paymentMethod",
        CASE WHEN b.no_payment_reason IS NOT NULL OR b.total_amount = 0 THEN 'NOT_REQUIRED'
             WHEN b.receipt_confirmed_at IS NOT NULL THEN 'RECEIVED' ELSE 'UNPAID' END AS "collectionStatus",
        coalesce(s.platform_credit_vnd, f.collected_vnd)::text AS "platformCollected",
        CASE WHEN b.receipt_confirmed_at IS NOT NULL
          THEN coalesce(s.driver_credit_vnd::numeric, b.driver_earnings)::text END AS "driverShare"
      FROM bookings b JOIN trips t ON t.id=b.trip_id JOIN users u ON u.id=b.passenger_id
      LEFT JOIN booking_wallet_settlements s ON s.booking_id=b.id AND s.driver_id=t.driver_id
      LEFT JOIN driver_wallet_fee_receivables f ON f.booking_id=b.id AND f.driver_id=t.driver_id
      WHERE b.trip_id=$1 AND b.fare_status='FINALIZED' AND b.status='COMPLETED'
      ORDER BY b.requested_at, b.id LIMIT 21 OFFSET $2
    `, [tripId, (page - 1) * 20]);
  }

  private validatePage(page: number): void {
    if (!Number.isInteger(page) || page < 1 || page > 10000)
      throw new BadRequestException('Trang báo cáo không hợp lệ.');
  }

  transactions(page: number, kind: string) {
    if (page < 1 || page > 10000 || !['ALL', 'FEE', 'TOPUP', 'WITHDRAWAL', 'BOOKING_WALLET'].includes(kind)) {
      throw new BadRequestException('Bộ lọc giao dịch không hợp lệ.');
    }
    return this.db.query(`
      WITH entries AS (
        SELECT j.*, CASE
          WHEN operation_id LIKE 'topup:%' THEN 'TOPUP'
           WHEN operation_id LIKE 'withdrawal-settle:%' AND available_delta_vnd = 0 THEN 'WITHDRAWAL'
          WHEN operation_id LIKE 'booking-fee:%' OR operation_id LIKE 'topup-fee:%' THEN 'FEE'
        END AS kind
        FROM driver_wallet_journal j
      ), transactions AS (
      SELECT e.operation_id AS id, e.driver_id AS "driverId", e.kind,
        CASE e.kind WHEN 'TOPUP' THEN ${walletReconciliationCode('NV', 'topup')}
          WHEN 'WITHDRAWAL' THEN ${walletReconciliationCode('RV', 'withdrawal')}
          ELSE 'FP-' || e.operation_id END AS "transactionCode",
        (abs(e.available_delta_vnd + e.held_delta_vnd))::text AS amount,
        e.created_at AS "createdAt", e.booking_id AS "bookingId", b.trip_id AS "tripId",
        f.due_vnd::text AS "feeDue", (f.due_vnd - f.collected_vnd)::text AS outstanding,
        b.receipt_confirmed_amount::text AS "passengerPaid", NULL::text AS "releasedVnd"
      FROM entries e LEFT JOIN bookings b ON b.id = e.booking_id
       LEFT JOIN driver_wallet_topups topup ON topup.driver_id = e.driver_id
         AND e.operation_id = 'topup:' || topup.id::text AND e.kind = 'TOPUP'
       LEFT JOIN driver_wallet_withdrawals withdrawal ON withdrawal.driver_id = e.driver_id
         AND withdrawal.id::text = substr(e.operation_id, length('withdrawal-settle:') + 1) AND e.kind = 'WITHDRAWAL'
      LEFT JOIN driver_wallet_fee_receivables f ON f.booking_id = e.booking_id AND f.driver_id = e.driver_id
       WHERE e.kind IS NOT NULL AND ($1 = 'ALL' OR e.kind = $1)
      UNION ALL
      SELECT 'booking-wallet:' || s.booking_id, s.driver_id, 'BOOKING_WALLET',
        'VC-' || s.booking_id, s.driver_credit_vnd::text, s.created_at, s.booking_id,
        b.trip_id, s.platform_credit_vnd::text, '0', s.collected_vnd::text, s.released_vnd::text
      FROM booking_wallet_settlements s JOIN bookings b ON b.id = s.booking_id
      WHERE $1 IN ('ALL', 'BOOKING_WALLET')
      )
      SELECT * FROM transactions ORDER BY "createdAt" DESC, "driverId", id DESC LIMIT 31 OFFSET $2
    `, [kind, (page - 1) * 30]);
  }
}
