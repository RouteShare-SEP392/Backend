import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import { lockDriverFees } from './driver-fee-ledger';
import { FeePeriod } from './driver-fees.dto';
import { WalletLedgerService } from '../wallets/services/accounts/wallet-ledger.service';
import { walletReconciliationCode } from '../wallets/wallet-reconciliation-code';

const TOPUP = 'id, driver_id AS "driverId", amount, created_at AS "createdAt", confirmed_at AS "confirmedAt"';
const validAmount = (x: string, signed = false) =>
  (signed ? /^-?[1-9]\d{0,11}$/ : /^[1-9]\d{0,11}$/).test(x);

@Injectable()
export class DriverFeesService {
  constructor(private readonly db: DataSource, private readonly config: ConfigService,
    private readonly walletLedger: WalletLedgerService) {}

  private receivingAccount() {
    const bankName = this.config.get<string>('DRIVER_FEE_BANK_NAME')?.trim();
    const accountHolder = this.config.get<string>('DRIVER_FEE_ACCOUNT_HOLDER')?.trim();
    const accountNumber = this.config.get<string>('DRIVER_FEE_ACCOUNT_NUMBER')?.trim();
    return bankName && accountHolder && accountNumber && /^\d{5,32}$/.test(accountNumber)
      ? { bankName, accountHolder, accountNumber } : undefined;
  }

  private async requireDriver(m: EntityManager, id: string, approved = true) {
    const [driver] = await m.query(`SELECT 1 FROM driver_profiles WHERE user_id=$1
      AND (NOT $2::boolean OR verification_status='APPROVED')`, [id, approved]);
    if (!driver) throw new NotFoundException('Không tìm thấy tài xế phù hợp.');
  }

  async wallet(id: string, page: number, approved = true) {
    await this.requireDriver(this.db.manager, id, approved);
    const [wallet] = await this.db.query(`SELECT balance, GREATEST(0, CEIL(100000-balance)) AS "suggestedTopup",
      balance <= 20000 AS "lowBalance", p.publish_mode AS "publishMode", p.effective_at AS "effectiveAt"
      FROM driver_fee_policy p CROSS JOIN (SELECT COALESCE(SUM(amount),0) AS balance FROM driver_fee_ledger WHERE driver_id=$1) l`, [id]);
    const [pending] = await this.db.query(`SELECT ${TOPUP}, bank_name AS "bankName", account_number AS "accountNumber", account_holder AS "accountHolder"
      FROM driver_fee_topups WHERE driver_id=$1 AND confirmed_at IS NULL`, [id]);
    const entries = await this.db.query(`SELECT id,kind,amount,note,created_at AS "createdAt" FROM driver_fee_ledger
      WHERE driver_id=$1 ORDER BY created_at DESC,id DESC LIMIT 30 OFFSET $2`, [id, this.offset(page)]);
    const receivingAccount = pending ? {bankName:pending.bankName, accountNumber:pending.accountNumber, accountHolder:pending.accountHolder}
      : wallet.effectiveAt ? this.receivingAccount() : undefined;
    return { ...wallet, pendingTopup: pending, entries, receivingAccount };
  }

  private offset(page: number) {
    if (!Number.isInteger(page) || page < 1 || page > 10000) throw new BadRequestException('Trang không hợp lệ.');
    return (page - 1) * 30;
  }

  walletAudit(page: number, exceptionsOnly: boolean, reference: string) {
    if (reference.length > 150) throw new BadRequestException('Mã giao dịch quá dài.');
    return this.db.query(`WITH entries AS (
      SELECT t.id::text, t.driver_id, 'TOPUP' AS kind,
        CASE WHEN t.credited_at IS NOT NULL THEN 'CREDITED'
          ELSE COALESCE(t.provider_status, CASE WHEN t.payment_link_id IS NULL
            AND t.created_at < now() - interval '30 seconds' THEN 'CHECKOUT_UNAVAILABLE'
            ELSE 'PENDING_PAYMENT' END) END AS status,
        t.amount_vnd::text AS amount, t.order_code::text AS reference, t.created_at,
        ${walletReconciliationCode('NV', 't')} AS code, NULL::timestamptz AS refunded_at,
        'NV-' || t.order_code::text AS legacy_code
      FROM driver_wallet_topups t
      UNION ALL
      SELECT t.id::text || ':' || x.provider_reference, t.driver_id, 'TOPUP_TRANSFER', x.status,
        x.amount_vnd::text, x.provider_reference, x.recorded_at, ${walletReconciliationCode('NV', 't')}, NULL::timestamptz,
        'NV-' || t.order_code::text
      FROM driver_wallet_topup_transfers x JOIN driver_wallet_topups t ON t.id=x.topup_id
      WHERE x.status='RECONCILIATION'
      UNION ALL
      SELECT w.id::text, w.driver_id, 'WITHDRAWAL', w.status, w.amount_vnd::text,
        w.id::text, w.created_at, ${walletReconciliationCode('RV', 'w')}, j.created_at, 'RV-' || w.id::text
      FROM driver_wallet_withdrawals w LEFT JOIN driver_wallet_journal j ON j.driver_id=w.driver_id
        AND j.operation_id='withdrawal-settle:' || w.id::text
        AND j.available_delta_vnd=w.amount_vnd AND j.held_delta_vnd=-w.amount_vnd
      UNION ALL
      SELECT j.operation_id, j.driver_id, 'LEGACY_TRANSFER', 'CREDITED', j.available_delta_vnd::text,
        substr(l.note, length('LEGACY_WALLET_TRANSFER:') + 1), j.created_at,
        'CV-' || l.id::text, NULL::timestamptz, NULL::text
      FROM driver_fee_ledger l JOIN driver_wallet_journal j
        ON j.driver_id=l.driver_id AND j.operation_id='legacy-transfer:' || l.id::text
    ) SELECT id, e.driver_id AS "driverId", kind, status, amount, reference, e.created_at AS "createdAt",
        code AS "transactionCode", refunded_at AS "refundedAt", wallet.available_vnd::text AS "availableVnd"
      FROM entries e LEFT JOIN driver_wallets wallet ON wallet.driver_id=e.driver_id
      WHERE (NOT $2::boolean OR status IN ('RECONCILIATION','CHECKOUT_UNAVAILABLE')
        OR (kind='WITHDRAWAL' AND (status IN ('QUEUED','PROCESSING') OR (status='FAILED' AND refunded_at IS NULL))))
        AND ($3='' OR lower(reference)=lower($3) OR lower(id)=lower($3)
           OR lower(legacy_code)=lower($3)
           OR lower(code)=lower($3) OR e.driver_id::text=lower($3))
      ORDER BY e.created_at DESC,id DESC LIMIT 30 OFFSET $1`, [this.offset(page), exceptionsOnly, reference.trim()]);
  }

  async requestTopup(id: string, amount: string) {
    if (!validAmount(amount)) throw new BadRequestException('Số tiền nạp phải là số nguyên dương.');
    return this.db.transaction(async m => {
      await lockDriverFees(m, id);
      await this.requireDriver(m, id);
      const [existing] = await m.query(`SELECT ${TOPUP} FROM driver_fee_topups WHERE driver_id=$1 AND confirmed_at IS NULL`, [id]);
      if (existing) {
        if (existing.amount !== `${amount}.00`) throw new ConflictException('Bạn đã có yêu cầu nạp đang chờ xử lý.');
        return existing;
      }
      const [policy] = await m.query('SELECT effective_at FROM driver_fee_policy');
      if (!policy.effective_at) throw new ConflictException('Chưa mở nạp số dư phí nền tảng.');
      const target = this.receivingAccount();
      if (!target) throw new ConflictException('Chưa cấu hình tài khoản nhận phí nền tảng.');
      const [row] = await m.query(`INSERT INTO driver_fee_topups(id,driver_id,amount,bank_name,account_number,account_holder)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING ${TOPUP}`, [randomUUID(), id, amount, target.bankName, target.accountNumber, target.accountHolder]);
      return row;
    });
  }

  pending(page: number) {
    return this.db.query(`SELECT ${TOPUP},jsonb_build_object('bankName',bank_name,'accountNumber',account_number,'accountHolder',account_holder) AS "receivingAccount"
      FROM driver_fee_topups WHERE confirmed_at IS NULL ORDER BY created_at,id LIMIT 30 OFFSET $1`, [this.offset(page)]);
  }

  async confirm(admin: string, id: string, bankRef: string, amount: string) {
    const reference = bankRef.trim().toUpperCase();
    if (!validAmount(amount) || !/^[A-Z0-9._:/-]{3,100}$/.test(reference)) throw new BadRequestException('Số tiền hoặc mã giao dịch ngân hàng không hợp lệ.');
    return this.db.transaction(async m => {
      const [topup] = await m.query(`SELECT ${TOPUP} FROM driver_fee_topups WHERE id=$1`, [id]);
      if (!topup) throw new NotFoundException('Không tìm thấy yêu cầu nạp.');
      await lockDriverFees(m, topup.driverId);
      if (topup.amount !== `${amount}.00`) throw new ConflictException('Tiền nhận phải khớp số tiền yêu cầu nạp.');
      const [previous] = await m.query('SELECT bank_reference FROM driver_fee_ledger WHERE id=$1', [id]);
      if (previous) {
        if (previous.bank_reference !== reference) throw new ConflictException('Yêu cầu đã dùng mã giao dịch khác.');
        return id;
      }
      const inserted = await m.query(`INSERT INTO driver_fee_ledger(id,driver_id,kind,amount,bank_reference,actor_id)
        VALUES($1,$2,'TOP_UP',$3,$4,$5) ON CONFLICT (bank_reference) DO NOTHING RETURNING id`, [id, topup.driverId, amount, reference, admin]);
      if (!inserted.length) throw new ConflictException('Mã giao dịch đã được đối soát.');
      await m.query('UPDATE driver_fee_topups SET confirmed_at=clock_timestamp() WHERE id=$1', [id]);
      return id;
    });
  }

  async policy(mode: number) {
    if (mode !== 0 && mode !== 1) throw new BadRequestException('Chế độ phải là 0 hoặc 1.');
    const canActivate = this.config.get<string>('DRIVER_FEE_ALLOW_ACTIVATION') === 'true' && Boolean(this.receivingAccount());
    const rows = await this.db.query(`WITH changed AS (
      UPDATE driver_fee_policy SET publish_mode=$1,effective_at=COALESCE(effective_at,clock_timestamp())
      WHERE effective_at IS NOT NULL OR $2 RETURNING publish_mode
    ) SELECT publish_mode FROM changed`, [mode, canActivate]);
    if (!rows.length) throw new ConflictException('Chưa cho phép kích hoạt thu phí hoặc chưa cấu hình tài khoản nhận phí.');
    return mode;
  }

  async readPolicy() {
    const [row] = await this.db.query(`SELECT publish_mode AS "publishMode", effective_at AS "effectiveAt",
      COALESCE(wallet_effective_at <= clock_timestamp(), false) AS "walletActive" FROM driver_fee_policy`);
    return row;
  }

  async adjust(admin: string, driver: string, id: string, amount: string, note: string) {
    const reason = note.trim();
    if (!validAmount(amount, true) || !reason || reason.length > 200 || /^LEGACY_WALLET_TRANSFER:/i.test(reason)) throw new BadRequestException('Nhập số tiền điều chỉnh và lý do hợp lệ (tối đa 200 ký tự).');
    return this.db.transaction(async m => {
      await lockDriverFees(m, driver);
      await this.requireDriver(m, driver, false);
      const inserted = await m.query(`INSERT INTO driver_fee_ledger(id,driver_id,kind,amount,actor_id,note)
        VALUES($1,$2,'ADJUSTMENT',$3,$4,$5) ON CONFLICT(id) DO NOTHING RETURNING id`, [id, driver, amount, admin, reason]);
      if (!inserted.length) {
        const [same] = await m.query(`SELECT id FROM driver_fee_ledger WHERE id=$1 AND driver_id=$2
          AND kind='ADJUSTMENT' AND amount=$3 AND actor_id=$4 AND note=$5`, [id, driver, amount, admin, reason]);
        if (!same) throw new ConflictException('Mã yêu cầu điều chỉnh đã được sử dụng.');
      }
      return id;
    });
  }

  async transferLegacyBalance(admin: string, driver: string, id: string, amount: string, reference: string) {
    const evidence = reference.trim().toUpperCase();
    if (!validAmount(amount) || !/^[A-Z0-9._:/-]{3,100}$/.test(evidence)) {
      throw new BadRequestException('Nhập số tiền nguyên dương và mã đối soát hợp lệ.');
    }
    const note = `LEGACY_WALLET_TRANSFER:${evidence}`;
    return this.db.transaction(async m => {
      await lockDriverFees(m, driver);
      const [previous] = await m.query(`SELECT 1 FROM driver_fee_ledger l
        JOIN driver_wallet_journal j ON j.driver_id=l.driver_id AND j.operation_id='legacy-transfer:' || l.id::text
        WHERE l.id=$1 AND l.driver_id=$2 AND l.actor_id=$3 AND l.amount=-$4::numeric AND l.note=$5`,
        [id, driver, admin, amount, note]);
      if (previous) return id;
      if (this.config.get<string>('DRIVER_FEE_ALLOW_LEGACY_TRANSFER') !== 'true') {
        throw new ConflictException('Chưa mở chuyển số dư ví phí cũ.');
      }
      await m.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [note]);
      const [used] = await m.query('SELECT 1 FROM driver_fee_ledger WHERE note=$1', [note]);
      if (used) throw new ConflictException('Mã đối soát đã dùng.');
      const [wallet] = await m.query('SELECT driver_id FROM driver_wallets WHERE driver_id=$1 FOR UPDATE', [driver]);
      if (!wallet) throw new ConflictException('Tài xế chưa mở ví mới.');
      const [debt] = await m.query(`SELECT 1 FROM driver_wallet_fee_receivables
        WHERE driver_id=$1 AND collected_vnd<due_vnd LIMIT 1`, [driver]);
      if (debt) throw new ConflictException('Cần xử lý phí còn nợ trước khi chuyển số dư.');
      const [balance] = await m.query(`SELECT
        $2::numeric <= LEAST(COALESCE(SUM(l.amount),0), COALESCE(SUM(l.amount) FILTER (
          WHERE (l.kind='TOP_UP' AND EXISTS (SELECT 1 FROM driver_fee_topups t
            WHERE t.id=l.id AND t.driver_id=l.driver_id AND t.confirmed_at IS NOT NULL)) OR l.amount<0),0)) AS eligible
        FROM driver_fee_ledger l WHERE l.driver_id=$1`, [driver, amount]);
      if (!balance.eligible) throw new ConflictException('Số dư đã đối soát không đủ để chuyển.');
      await m.query(`INSERT INTO driver_fee_ledger(id,driver_id,kind,amount,actor_id,note)
        VALUES($1,$2,'ADJUSTMENT',-$3::numeric,$4,$5)`, [id, driver, amount, admin, note]);
      await this.walletLedger.apply(m, driver, {
        operationId: `legacy-transfer:${id}`, availableDeltaVnd: BigInt(amount), heldDeltaVnd: 0n,
      });
      return id;
    });
  }

  async report(period: FeePeriod, date: Date, driver?: string, approved = true) {
    if (driver) await this.requireDriver(this.db.manager, driver, approved);
    const [report] = await this.db.query(`WITH local_start AS (
      SELECT date_trunc($1,$2::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh') AS t
    ), local_bounds AS (
      SELECT t, t + CASE $1 WHEN 'day' THEN interval '1 day' WHEN 'week' THEN interval '1 week'
          WHEN 'month' THEN interval '1 month' ELSE interval '3 months' END AS stop,
        CASE $1 WHEN 'day' THEN 'hour' WHEN 'quarter' THEN 'month' ELSE 'day' END AS grain FROM local_start
    ), span AS (
      SELECT *, t AT TIME ZONE 'Asia/Ho_Chi_Minh' AS start, stop AT TIME ZONE 'Asia/Ho_Chi_Minh' AS "end"
      FROM local_bounds
    ), received AS (
      SELECT date_trunc(s.grain,b.receipt_confirmed_at AT TIME ZONE 'Asia/Ho_Chi_Minh') AS slot,
        sum(b.receipt_confirmed_amount) FILTER (WHERE b.receipt_method='CASH') AS cash,
        sum(b.receipt_confirmed_amount) FILTER (WHERE b.receipt_method='BANK_TRANSFER') AS transfer,
        sum(b.receipt_confirmed_amount) FILTER (WHERE b.receipt_method IS NULL) AS other
      FROM bookings b JOIN trips t ON t.id=b.trip_id CROSS JOIN span s
      WHERE (t.driver_id=$3 OR $3::uuid IS NULL) AND b.fare_status='FINALIZED' AND b.no_payment_reason IS NULL
        AND b.receipt_confirmed_at >= s.start AND b.receipt_confirmed_at < s."end"
      GROUP BY 1
    ), points AS (
      SELECT g.slot, coalesce(r.cash,0) AS cash, coalesce(r.transfer,0) AS transfer, coalesce(r.other,0) AS other
      FROM span s CROSS JOIN LATERAL generate_series(s.t,s.stop,('1 '||s.grain)::interval) g(slot)
      LEFT JOIN received r ON r.slot=g.slot WHERE g.slot < s.stop
    ), rides AS (
      SELECT sum(cash) AS cash, sum(transfer) AS transfer, sum(other) AS other,
        jsonb_agg(jsonb_build_object('start',slot AT TIME ZONE 'Asia/Ho_Chi_Minh',
          'cash',cash::text,'transfer',transfer::text,'other',other::text) ORDER BY slot) AS buckets
      FROM points
    ), outstanding AS (
      SELECT coalesce(sum(b.total_amount),0) AS unpaid
      FROM bookings b JOIN trips t ON t.id=b.trip_id CROSS JOIN span s
      WHERE (t.driver_id=$3 OR $3::uuid IS NULL) AND b.fare_status='FINALIZED' AND b.no_payment_reason IS NULL
        AND b.receipt_confirmed_at IS NULL AND EXISTS (SELECT 1 FROM booking_stop_events e WHERE e.booking_id=b.id
          AND e.event_type='ALIGHT' AND e.occurred_at >= s.start AND e.occurred_at < s."end")
    ), ledger AS (
      SELECT coalesce(-sum(amount) FILTER (WHERE kind='BOOKING_FEE'),0) AS fees,
        coalesce(sum(amount) FILTER (WHERE kind='TOP_UP'),0) AS topups
       FROM (
         SELECT driver_id, kind, amount, created_at FROM driver_fee_ledger
         UNION ALL
         SELECT driver_id, 'BOOKING_FEE', available_delta_vnd, created_at FROM driver_wallet_journal
           WHERE operation_id LIKE 'booking-fee:%' OR operation_id LIKE 'topup-fee:%'
         UNION ALL
         SELECT driver_id, 'TOP_UP', amount_vnd, credited_at FROM driver_wallet_topups
           WHERE credited_at IS NOT NULL
       ) l CROSS JOIN span s WHERE (l.driver_id=$3 OR $3::uuid IS NULL)
        AND l.created_at>=s.start AND l.created_at<s."end"
    ) SELECT s.start,s."end",r.*,o.unpaid,l.*,cash+transfer+other-fees AS net
      FROM span s CROSS JOIN rides r CROSS JOIN outstanding o CROSS JOIN ledger l`, [period, date, driver ?? null]);
    return { ...report, buckets: report.buckets.map((point: {start: string}) => ({ ...point, start: new Date(point.start) })) };
  }
}
