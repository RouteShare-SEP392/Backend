import { BadRequestException, Injectable } from '@nestjs/common';
import { Field, ID, ObjectType } from '@nestjs/graphql';
import { DataSource } from 'typeorm';
import { walletReconciliationCode } from '../../wallet-reconciliation-code';

@ObjectType()
export class WalletHistoryEntry {
  @Field() id: string;
  @Field() kind: string;
  @Field() amountVnd: string;
  @Field(() => String, { nullable: true }) availableDeltaVnd: string | null;
  @Field() status: string;
  @Field() createdAt: Date;
  @Field() transactionCode: string;
  @Field(() => Date, { nullable: true }) refundedAt: Date | null;
  @Field(() => String, { nullable: true }) reference: string | null;
  @Field(() => String, { nullable: true }) feesVnd: string | null;
  @Field(() => ID, { nullable: true }) bookingId: string | null;
  @Field(() => ID, { nullable: true }) tripId: string | null;
}

@Injectable()
export class WalletHistoryService {
  constructor(private readonly db: DataSource) {}

  list(
    driverId: string,
    kind: string,
    offset: number,
    limit: number,
    bookingId?: string,
  ): Promise<WalletHistoryEntry[]> {
    if (
      !['ALL', 'TOPUP', 'WITHDRAWAL', 'FEE'].includes(kind) ||
      offset < 0 ||
      limit < 1 ||
      limit > 30
    ) {
      throw new BadRequestException('Bộ lọc giao dịch không hợp lệ.');
    }
    return this.db.query(
      `
      SELECT id, kind, amount AS "amountVnd", status, created_at AS "createdAt",
        reference, fees AS "feesVnd", booking_id AS "bookingId", trip_id AS "tripId",
        code AS "transactionCode",
        refunded_at AS "refundedAt", available_delta AS "availableDeltaVnd"
      FROM (
        SELECT t.id::text, 'TOPUP' AS kind, t.amount_vnd::text AS amount,
          CASE WHEN t.credited_at IS NOT NULL THEN 'CREDITED'
            WHEN t.provider_status IS NOT NULL THEN t.provider_status
            WHEN t.checkout_url IS NOT NULL THEN 'PENDING_PAYMENT'
            WHEN t.created_at < now() - interval '30 seconds' THEN 'CHECKOUT_UNAVAILABLE'
            ELSE 'CREATING' END AS status, t.created_at, t.order_code::text AS reference,
          CASE WHEN t.credited_at IS NOT NULL THEN
            (SELECT COALESCE(-sum(j.available_delta_vnd), 0)::text FROM driver_wallet_journal j
             WHERE j.driver_id = $1 AND j.operation_id LIKE 'topup-fee:' || t.id::text || ':%')
            END AS fees, NULL::uuid AS booking_id, NULL::uuid AS trip_id, NULL::timestamptz AS refunded_at,
            ${walletReconciliationCode('NV', 't')} AS code, NULL::text AS available_delta
        FROM driver_wallet_topups t WHERE t.driver_id = $1 AND $2 IN ('ALL', 'TOPUP')
        UNION ALL
         SELECT w.id::text, 'WITHDRAWAL', w.amount_vnd::text, w.status, w.created_at, w.id::text,
            NULL, NULL::uuid, NULL::uuid, j.created_at, ${walletReconciliationCode('RV', 'w')}, NULL::text
         FROM driver_wallet_withdrawals w
         LEFT JOIN driver_wallet_journal j ON j.driver_id = w.driver_id
           AND j.operation_id = 'withdrawal-settle:' || w.id::text
           AND j.available_delta_vnd = w.amount_vnd AND j.held_delta_vnd = -w.amount_vnd
         WHERE w.driver_id = $1 AND $2 IN ('ALL', 'WITHDRAWAL')
        UNION ALL
        SELECT j.operation_id, 'FEE', (-j.available_delta_vnd)::text, 'SUCCEEDED',
            j.created_at, NULL, NULL, CASE WHEN t.id IS NOT NULL THEN b.id END, t.id, NULL::timestamptz,
            'FP-' || j.operation_id, j.available_delta_vnd::text
        FROM driver_wallet_journal j
        LEFT JOIN bookings b ON b.id = j.booking_id
        LEFT JOIN trips t ON t.id = b.trip_id AND t.driver_id = j.driver_id
        WHERE j.driver_id = $1 AND $2 IN ('ALL', 'FEE')
          AND (j.operation_id LIKE 'booking-fee:%' OR j.operation_id LIKE 'topup-fee:%')
        UNION ALL
        SELECT j.operation_id,
            CASE WHEN j.operation_id LIKE 'booking-hold:%' THEN 'BOOKING_HOLD'
                 WHEN j.operation_id LIKE 'booking-release:%' THEN 'BOOKING_RELEASE'
                 WHEN j.operation_id LIKE 'booking-wallet-charge:%' THEN 'BOOKING_PAYMENT'
                 ELSE 'BOOKING_INCOME' END,
            (CASE WHEN j.operation_id LIKE 'booking-wallet-charge:%'
              THEN -j.held_delta_vnd - j.available_delta_vnd
              ELSE abs(j.available_delta_vnd) END)::text,
            'SUCCEEDED', j.created_at, NULL, NULL, b.id, b.trip_id, NULL::timestamptz,
            'VC-' || b.id::text, j.available_delta_vnd::text
        FROM driver_wallet_journal j JOIN bookings b ON b.id = j.booking_id
        WHERE j.driver_id = $1 AND $2 = 'ALL'
          AND (j.operation_id LIKE 'booking-hold:%' OR j.operation_id LIKE 'booking-release:%'
            OR j.operation_id LIKE 'booking-wallet-charge:%' OR j.operation_id LIKE 'booking-wallet-credit:%')
      ) entries WHERE ($5::uuid IS NULL OR booking_id = $5)
      ORDER BY created_at DESC, kind, id DESC LIMIT $3 OFFSET $4
    `,
      [driverId, kind, limit, offset, bookingId ?? null],
    );
  }
}
