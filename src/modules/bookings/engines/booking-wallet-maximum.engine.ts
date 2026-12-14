import type { EntityManager } from 'typeorm';
import { estimateBookingFare, type FareSpan } from './estimated-fare.engine';
import { moneyCents } from './finalized-fare.engine';
import { discountedEstimate } from './repeat-passenger-discount.engine';

export async function bookingWalletMaximum(
  manager: EntityManager,
  spans: readonly FareSpan[],
  seatsBooked: number,
  discountPercent: number,
  platformFeePercent: string,
  pickupSurchargeVnd = 0,
): Promise<bigint> {
  const fullShare = await estimateBookingFare(manager, spans, [], seatsBooked);
  const payable = discountedEstimate(
    fullShare,
    discountPercent,
    platformFeePercent,
    pickupSurchargeVnd,
  );
  return moneyCents(payable) / 100n;
}
