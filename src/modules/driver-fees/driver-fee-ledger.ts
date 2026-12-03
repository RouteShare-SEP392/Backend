import { ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { EntityManager } from 'typeorm';
import {
  checkWalletPublication,
  DRIVER_FEE_BALANCE_EXHAUSTED,
} from '../wallets/services/accounts/wallet-publication.service';

export { DRIVER_FEE_BALANCE_EXHAUSTED };

export function lockDriverFees(manager: EntityManager, driverId: string) {
  return manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`driver-fees:${driverId}`]);
}

export async function recordCollectedBookingFee(
  manager: EntityManager, driverId: string, bookingId: string,
) {
  await lockDriverFees(manager, driverId);
  await manager.query(`
    INSERT INTO driver_fee_ledger(id, driver_id, kind, amount, booking_id, actor_id, created_at)
    SELECT $3, $1, 'BOOKING_FEE', -b.platform_fee, b.id, $1, b.receipt_confirmed_at
    FROM bookings b CROSS JOIN driver_fee_policy p
    WHERE b.id = $2 AND b.platform_fee > 0 AND b.receipt_confirmed_by = $1
      AND b.requested_at >= p.effective_at AND b.receipt_confirmed_at >= p.effective_at
    ON CONFLICT (booking_id) DO NOTHING`, [driverId, bookingId, randomUUID()]);
}

export async function assertDriverFeePublishingAllowed(manager: EntityManager, driverId: string) {
  const [policy] = await manager.query('SELECT publish_mode, effective_at FROM driver_fee_policy');
  if (!policy?.effective_at || policy.publish_mode !== 1) return;
  await lockDriverFees(manager, driverId);
  const [row] = await manager.query(`SELECT COALESCE(SUM(amount), 0) <= 0 AS depleted
    FROM driver_fee_ledger WHERE driver_id = $1`, [driverId]);
  if (row.depleted) {
    throw Object.assign(new ForbiddenException('Số dư phí nền tảng đã hết. Nạp thêm để đăng chuyến mới.'),
      { code: DRIVER_FEE_BALANCE_EXHAUSTED });
  }
}

export async function resolvePublicationFeePolicy(
  manager: EntityManager,
  driverId: string,
  minimumWalletBalanceVnd: number,
  estimatedFeeVnd = 0n,
): Promise<boolean> {
  const [policy] = await manager.query(
    'SELECT wallet_effective_at <= clock_timestamp() AS active FROM driver_fee_policy',
  );
  if (policy?.active) {
    await checkWalletPublication(manager, driverId, minimumWalletBalanceVnd, estimatedFeeVnd);
    return true;
  }
  await assertDriverFeePublishingAllowed(manager, driverId);
  return false;
}
