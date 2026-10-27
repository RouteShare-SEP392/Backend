/** Short public labels only; never include coordinates, media URLs or phone numbers. */
export function compactLabel(value: string | null | undefined, fallback = 'Điểm đã chọn'): string {
  const label = value?.split(',')[0].replace(/\s+/g, ' ').trim() || fallback;
  return label.length > 52 ? `${label.slice(0, 51).trimEnd()}…` : label;
}

export function vietnamNotificationTime(value: Date | string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('Thời gian thông báo không hợp lệ.');
  const parts = new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', hourCycle: 'h23'})
    .formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get('hour')}:${get('minute')}, ${get('day')}/${get('month')}`;
}

export function segmentSummary(pickup: string, dropoff: string, time: Date | string, seats: number): string {
  return `${compactLabel(pickup)} → ${compactLabel(dropoff)} · Đón ${vietnamNotificationTime(time)} · ${seats} chỗ.`;
}
