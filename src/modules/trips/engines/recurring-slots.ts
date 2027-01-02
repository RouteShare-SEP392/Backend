import { BadRequestException } from "@nestjs/common";
import type { EffectiveSettings } from "../../settings/settings.registry";

type SlotPolicy = Pick<EffectiveSettings,
  "scheduleConflictBufferMinutes" | "maxRecurringTimeSlotsPerDay">;

export function validateSlotTimes(
  weekdays: readonly number[],
  times: readonly string[],
  durationMs: number,
  policy: SlotPolicy,
): string[] {
  if (!weekdays.length || new Set(weekdays).size !== weekdays.length ||
      weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6))
    throw new BadRequestException("Ngày lặp lại không hợp lệ.");
  if (!times.length || times.length > policy.maxRecurringTimeSlotsPerDay)
    throw new BadRequestException(`Chọn từ 1 đến ${policy.maxRecurringTimeSlotsPerDay} khung giờ mỗi ngày.`);
  if (new Set(times).size !== times.length ||
      times.some(time => !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)))
    throw new BadRequestException("Giờ khởi hành phải khác nhau và có dạng HH:mm.");
  if (!Number.isFinite(durationMs) || durationMs <= 0)
    throw new BadRequestException("Thời lượng chuyến đi không hợp lệ.");

  const sorted = [...times].sort();
  const dayMs = 24 * 60 * 60000;
  const starts = [...weekdays].sort((a,b) => a-b).flatMap(day =>
    sorted.map(time => {
      const [hours, minutes] = time.split(":").map(Number);
      return day * dayMs + (hours * 60 + minutes) * 60000;
    }));
  // Close the weekly cycle to check the last arrival against next week's first trip.
  starts.push(starts[0] + 7 * dayMs);
  const spacing = durationMs + policy.scheduleConflictBufferMinutes * 60000;
  for (let i = 1; i < starts.length; i++) {
    if (starts[i] - starts[i - 1] < spacing)
      throw new BadRequestException(`Sau khi đến nơi cần nghỉ ít nhất ${policy.scheduleConflictBufferMinutes} phút trước chuyến tiếp theo.`);
  }
  return sorted;
}
