import { ForbiddenException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

export const DRIVER_FEE_BALANCE_EXHAUSTED = 'DRIVER_FEE_BALANCE_EXHAUSTED';

export async function checkWalletPublication(
  manager: EntityManager,
  driverId: string,
  minimumVnd: number,
  estimatedFeeVnd = 0n,
): Promise<void> {
  const [wallet] = await manager.query(
    'SELECT available_vnd FROM driver_wallets WHERE driver_id = $1 FOR UPDATE',
    [driverId],
  );
  const available = wallet ? BigInt(wallet.available_vnd) : null;
  const configuredMinimum = BigInt(minimumVnd);
  const minimum = estimatedFeeVnd > configuredMinimum ? estimatedFeeVnd : configuredMinimum;
  let message: string;
  if (available === null) {
    message = 'Bạn chưa mở ví tài xế. Mở ví để đăng chuyến.';
  } else if (available < minimum) {
    message = `Cần có ${minimum.toLocaleString('vi-VN')} đ trong ví để đăng chuyến (phí nền tảng dự kiến: ${estimatedFeeVnd.toLocaleString('vi-VN')} đ). Bạn cần nạp thêm ${(minimum - available).toLocaleString('vi-VN')} đ.`;
  } else {
    const [debt] = await manager.query(
      `SELECT EXISTS (
         SELECT 1 FROM driver_wallet_fee_receivables
         WHERE driver_id = $1 AND collected_vnd < due_vnd
       ) AS has_debt`,
      [driverId],
    );
    if (!debt.has_debt) return;
    message = 'Ví còn phí nền tảng chưa thanh toán. Mở Ví để kiểm tra khoản phí và nạp tiền.';
  }
  throw Object.assign(
    new ForbiddenException(message),
    { code: DRIVER_FEE_BALANCE_EXHAUSTED },
  );
}
