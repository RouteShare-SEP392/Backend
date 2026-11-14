import { applyFarePolicy } from "./journey-fare.engine";

export function effectiveRepeatPassengerRate(saved: number, cap: number, fee: string): number {
  const feeBasisPoints = Math.round(Number(fee) * 100);
  const tripCap = Math.max(0, Math.floor((10000 - feeBasisPoints) / 500) * 5);
  return Math.min(saved, cap, tripCap);
}

export function discountedEstimate(base: string, rate: number, fee: string): string {
  const total = applyFarePolicy(base, String(rate), fee).totalAmount;
  return (Math.round(Number(total) / 100) * 100).toFixed(2);
}
