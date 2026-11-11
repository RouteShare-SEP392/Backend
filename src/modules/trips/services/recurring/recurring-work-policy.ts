export const RECURRING_WORK_SCAN_MS=30_000;
export const RECURRING_WORK_LEASE_SECONDS=120;
export const RECURRING_WORK_MAX_ATTEMPTS=5;
export class RecurringLeaseLostError extends Error {
  constructor() {super('Quyền xử lý công việc định kỳ đã hết hạn.');}
}
