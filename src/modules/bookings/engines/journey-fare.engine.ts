import { BadRequestException } from "@nestjs/common";
import {
  allocateIntervalCents,
  moneyCents,
  moneyText,
  roundPayableCents,
  roundWholeVndCents,
} from "./finalized-fare.engine";
import {
  FareAmounts,
  JourneyFareAllocation,
  JourneyFareInput,
  RoutePosition,
} from "./journey-fare.types";

export function applyFarePolicy(
  baseAmount: string,
  discountPercent: string,
  feePercent: string,
  roundPayable: boolean | "UNIT" = false,
  pickupSurchargeVnd = 0,
): FareAmounts {
  const base = moneyCents(baseAmount),
    discountRate = moneyCents(discountPercent),
    feeRate = moneyCents(feePercent);
  if (discountRate > 10000n || feeRate > 10000n)
    throw new BadRequestException("Tỷ lệ phí không hợp lệ.");
  const rawFee = (base * feeRate + 5000n) / 10000n;
  const gross = base + rawFee;
  const rawDiscount = (gross * discountRate + 5000n) / 10000n;
  const wholeUnits = roundPayable === "UNIT";
  const chargedBase = wholeUnits ? roundWholeVndCents(base) : base;
  const fee = wholeUnits ? roundWholeVndCents(rawFee) : rawFee;
  const roundedDiscount = wholeUnits ? roundWholeVndCents(rawDiscount) : rawDiscount;
  const subtotal = chargedBase + fee;
  const discount = roundedDiscount > subtotal ? subtotal : roundedDiscount;
  const tripPayable = roundPayable === true ? roundPayableCents(subtotal - discount) : subtotal - discount;
  const payable = tripPayable + BigInt(pickupSurchargeVnd) * 100n;
  return {
    baseAmount: moneyText(chargedBase),
    discountAmount: moneyText(discount),
    totalAmount: moneyText(payable),
    platformFee: moneyText(fee),
    driverEarnings: moneyText(payable - fee),
  };
}

/** Intervals are priced and coverage is split by saved PostGIS geography before entering this pure engine. */
export function allocateJourneyFare(
  input: JourneyFareInput,
): JourneyFareAllocation {
  const legs = new Map(input.legs.map((l) => [l.id, l.sequenceOrder]));
  const position = (p: RoutePosition) => {
    const leg = legs.get(p.tripLegId),
      fraction = Number(p.fraction);
    if (
      leg === undefined ||
      !Number.isFinite(fraction) ||
      fraction < 0 ||
      fraction > 1
    )
      throw new BadRequestException("Vị trí trên tuyến không hợp lệ.");
    return leg + fraction;
  };
  const target = input.bookings.find((b) => b.id === input.targetBookingId);
  if (!target) throw new BadRequestException("Không tìm thấy đặt chỗ.");
  const boards = new Map(
    input.events
      .filter((e) => e.type === "BOARD")
      .map((e) => [e.bookingId, position(e.position)]),
  );
  const alights = new Map(
    input.events
      .filter((e) => e.type === "ALIGHT")
      .map((e) => [e.bookingId, position(e.position)]),
  );
  const exit = position(input.exitPosition),
    board = boards.get(target.id);
  if (board === undefined || exit < board || exit > position(target.dropoff))
    throw new BadRequestException("Chưa thể chốt chi phí đặt chỗ.");
  let total = 0n;
  const assignments: JourneyFareAllocation["assignments"] = [];
  for (const i of input.intervals) {
    const start = position({
      tripLegId: i.tripLegId,
      fraction: i.startFraction,
    });
    const end = position({ tripLegId: i.tripLegId, fraction: i.endFraction });
    if (end <= start)
      throw new BadRequestException("Chặng tính tiền không hợp lệ.");
    if (start < board || end > position(target.dropoff)) continue;
    const forward = start >= exit;
    if (forward && input.mode !== "EARLY") continue;
    if (!forward && end > exit)
      throw new BadRequestException("Cần tách chặng tại điểm trả khách.");
    const cost = moneyCents(i.amount);
    const covered = input.coverage
      .filter((c) => c.intervalId === i.id)
      .reduce((n, c) => n + moneyCents(c.baseAmount), 0n);
    if (covered > cost)
      throw new BadRequestException("Chi phí chặng đã được phân bổ vượt mức.");
    const occupants = input.bookings.filter((b) => {
      const began = boards.get(b.id),
        ended = alights.get(b.id);
      if (began === undefined) return false;
      if (forward)
        return (
          began <= exit &&
          (b.id === target.id || ended === undefined || ended > exit) &&
          position(b.pickup) <= start &&
          position(b.dropoff) >= end
        );
      return began <= start && (ended === undefined || ended >= end);
    });
    const share = allocateIntervalCents(
      moneyText(cost - covered),
      occupants.map((b) => ({ id: b.id, seats: b.seats })),
    ).find((s) => s.id === target.id);
    if (!share) throw new BadRequestException("Thiếu dữ liệu lên xuống xe.");
    assignments.push({
      intervalId: i.id,
      baseAmount: moneyText(share.cents),
      forward,
    });
    total += share.cents;
  }
  return {
    ...applyFarePolicy(
      moneyText(total),
      target.discountPercent,
      input.feePercent,
      input.roundPayable,
      input.pickupSurchargeVnd,
    ),
    assignments,
  };
}
