import { ForbiddenException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

export const DRIVER_FEE_BALANCE_EXHAUSTED = 'DRIVER_FEE_BALANCE_EXHAUSTED';

export async function checkWalletPublication(
  manager: EntityManager,
  driverId: string,
  minimumVnd: number,
): Promise<void> {
  const [wallet] = await manager.query(
    'SELECT available_vnd FROM driver_wallets WHERE driver_id = $1 FOR UPDATE',
    [driverId],
  );
  if (wallet && BigInt(wallet.available_vnd) >= BigInt(minimumVnd)) {
    const [debt] = await manager.query(
      `SELECT EXISTS (
         SELECT 1 FROM driver_wallet_fee_receivables
         WHERE driver_id = $1 AND collected_vnd < due_vnd
       ) AS has_debt`,
      [driverId],
    );
    if (!debt.has_debt) return;
  }
  throw Object.assign(
    new ForbiddenException(
      'Vui lòng mở ví, thanh toán phí còn nợ và nạp đủ số dư để đăng chuyến.',
    ),
    { code: DRIVER_FEE_BALANCE_EXHAUSTED },
  );
}
