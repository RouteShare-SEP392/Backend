import { applyFarePolicy } from "./journey-fare.engine";
import { moneyCents, moneyText } from "./finalized-fare.engine";

export function effectiveRepeatPassengerRate(saved: number, cap: number, fee: string): number {
  const feeBasisPoints = Math.round(Number(fee) * 100);
  const tripCap = Math.max(0, Math.floor((10000 - feeBasisPoints) / 500) * 5);
  return Math.min(saved, cap, tripCap);
}

export function discountedEstimate(base: string, rate: number, fee: string, pickupSurchargeVnd = 0): string {
  return applyFarePolicy(base, String(rate), fee, "UNIT", pickupSurchargeVnd).totalAmount;
}

export function estimateFareDetails(base: string, rate: number, fee: string, pickupSurchargeVnd = 0) {
  const { baseAmount, platformFee, discountAmount, totalAmount } =
    applyFarePolicy(base, String(rate), fee, "UNIT", pickupSurchargeVnd);
  const beforeRounding = moneyCents(baseAmount) + moneyCents(platformFee) - moneyCents(discountAmount);
  return {
    originalEstimatedTotalAmount: discountedEstimate(base, 0, fee, pickupSurchargeVnd),
    estimatedTotalAmount: totalAmount,
    repeatPassengerDiscountPercent: rate,
    estimatedFareDetails: {
      platformFeePercent: fee,
      baseAmount,
      platformFee,
      discountAmount,
      ...(pickupSurchargeVnd > 0 ? { pickupSurchargeVnd } : {}),
      roundingAdjustment: moneyText(moneyCents(totalAmount) - beforeRounding - BigInt(pickupSurchargeVnd) * 100n),
    },
  };
}
