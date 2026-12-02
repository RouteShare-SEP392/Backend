import { BadRequestException } from '@nestjs/common';
import {
  moneyCents,
  roundPayableCents,
} from '../../bookings/engines/finalized-fare.engine';

export function allocateWalletFee(originalFee: string, availableVnd: bigint) {
  if (availableVnd < 0n) {
    throw new BadRequestException('Số dư khả dụng không hợp lệ.');
  }

  const dueVnd = roundPayableCents(moneyCents(originalFee)) / 100n;
  const collectedVnd = availableVnd < dueVnd ? availableVnd : dueVnd;
  return { dueVnd, collectedVnd, outstandingVnd: dueVnd - collectedVnd };
}
