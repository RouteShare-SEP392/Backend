import { BadRequestException } from "@nestjs/common";
export function moneyCents(value: string): bigint {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value))
    throw new BadRequestException("Số tiền không hợp lệ.");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}
export const moneyText = (cents: bigint) => {
  const n = cents < 0n ? -cents : cents;
  return `${cents < 0n ? "-" : ""}${n / 100n}.${String(n % 100n).padStart(2, "0")}`;
};
export function roundPayableCents(cents: bigint): bigint {
  return ((cents + 5000n) / 10000n) * 10000n;
}
export function formatPayableVnd(value: string): string {
  return `${(roundPayableCents(moneyCents(value)) / 100n).toLocaleString("vi-VN")} đ`;
}
export function formatRecordedVnd(value: string): string {
  const cents = moneyCents(value);
  const whole = (cents / 100n).toLocaleString("vi-VN");
  const fraction = cents % 100n;
  return `${whole}${fraction ? "," + String(fraction).padStart(2, "0").replace(/0$/, "") : ""} đ`;
}
export function allocateIntervalCents(
  amount: string,
  occupants: Array<{ id: string; seats: number }>,
): Array<{ id: string; cents: bigint }> {
  const total = moneyCents(amount);
  if (
    occupants.some((o) => !Number.isInteger(o.seats) || o.seats < 1) ||
    new Set(occupants.map((o) => o.id)).size !== occupants.length
  )
    throw new BadRequestException("Số ghế tính tiền không hợp lệ.");
  if (!occupants.length) return [];
  const count = BigInt(occupants.reduce((n, o) => n + o.seats, 0));
  const parts = occupants.map((o) => ({
    id: o.id,
    cents: (total * BigInt(o.seats)) / count,
    remainder: (total * BigInt(o.seats)) % count,
  }));
  let remaining = total - parts.reduce((n, p) => n + p.cents, 0n);
  for (const p of [...parts].sort((a, b) =>
    a.remainder === b.remainder
      ? a.id.localeCompare(b.id)
      : a.remainder > b.remainder
        ? -1
        : 1,
  )) {
    if (!remaining) break;
    p.cents++;
    remaining--;
  }
  return parts.map(({ id, cents }) => ({ id, cents }));
}
