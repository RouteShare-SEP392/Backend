export function effectiveRepeatPassengerRate(saved: number, cap: number, fee: string): number {
  const feeBasisPoints = Math.round(Number(fee) * 100);
  const tripCap = Math.max(0, Math.floor((10000 - feeBasisPoints) / 500) * 5);
  return Math.min(saved, cap, tripCap);
}

export function discountedEstimate(base: string, rate: number): string {
  const cents = Math.round(Number(base) * 100);
  const discount = Math.round(cents * rate / 100);
  return ((cents - discount) / 100).toFixed(2);
}
