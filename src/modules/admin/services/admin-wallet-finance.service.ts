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
          0::bigint AS deposit, 0::bigint AS withdrawal
        FROM driver_wallet_fee_receivables
        UNION ALL
        SELECT created_at, platform_credit_vnd, platform_credit_vnd, 0::bigint, 0::bigint
        FROM booking_wallet_settlements
        UNION ALL
        SELECT created_at, 0,
          CASE WHEN operation_id LIKE 'booking-fee:%' OR operation_id LIKE 'topup-fee:%'
            THEN -available_delta_vnd ELSE 0 END,
          CASE WHEN operation_id LIKE 'topup:%' THEN available_delta_vnd ELSE 0 END,
           CASE WHEN operation_id LIKE 'withdrawal-settle:%' AND available_delta_vnd = 0
             THEN -held_delta_vnd ELSE 0 END
        FROM driver_wallet_journal
        WHERE operation_id LIKE 'booking-fee:%' OR operation_id LIKE 'topup-fee:%'
          OR operation_id LIKE 'topup:%' OR operation_id LIKE 'withdrawal-settle:%'
      ), daily AS (
        SELECT (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
          sum(accrued) AS accrued, sum(collected) AS collected,
          sum(deposit) AS deposit, sum(withdrawal) AS withdrawal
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
        (SELECT coalesce(sum(accrued - collected), 0)::text FROM daily WHERE day <= p.last) AS outstanding
      FROM periods p LEFT JOIN daily d ON d.day BETWEEN p.first AND p.last
      GROUP BY p.first, p.last ORDER BY p.first
    `, [days, weekly ? 'week' : 'day']);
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
