import { BadRequestException } from '@nestjs/common';
import {
  moneyCents,
  roundPayableCents,
} from '../../bookings/engines/finalized-fare.engine';

export function estimatePublicationFeeVnd(totalEstimatedFare: number, feePercent: number): bigint {
  // The fare is in whole VND; basis points give the fee in hundredths of VND after / 100.
  const feeCents = (BigInt(totalEstimatedFare) * moneyCents(feePercent.toFixed(2)) + 50n) / 100n;
  return roundPayableCents(feeCents) / 100n;
}

export function allocateWalletFee(originalFee: string, availableVnd: bigint) {
  if (availableVnd < 0n) {
    throw new BadRequestException('Số dư khả dụng không hợp lệ.');
  }

  const dueVnd = roundPayableCents(moneyCents(originalFee)) / 100n;
  const collectedVnd = availableVnd < dueVnd ? availableVnd : dueVnd;
  return { dueVnd, collectedVnd, outstandingVnd: dueVnd - collectedVnd };
}
