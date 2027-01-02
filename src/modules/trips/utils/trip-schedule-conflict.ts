/** Busy intervals are safe to disclose without exposing another owner's trip data. */
export function scheduleBusyReason(departure: Date, arrival: Date, minutes: number): string {
  const format = (date: Date) =>
    new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(date);
  if (
    !Number.isFinite(new Date(departure).getTime()) ||
    !Number.isFinite(new Date(arrival).getTime())
  )
    return `Tài xế hoặc phương tiện đã có chuyến khác; cần khoảng đệm ${minutes} phút giữa các chuyến.`;
  return `Trùng lịch: tài xế hoặc phương tiện bận từ ${format(new Date(departure))} đến ${format(new Date(arrival))}, cần khoảng đệm ${minutes} phút giữa các chuyến.`;
}

export function schedulesOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
  bufferMs: number,
): boolean {
  return aStart < bEnd + bufferMs && bStart < aEnd + bufferMs;
}
