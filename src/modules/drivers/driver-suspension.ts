export function driverSuspensionMessage(until: Date): string {
  const deadline = until.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  return `Tài khoản tài xế của bạn đang bị tạm khóa quyền tạo chuyến đến ${deadline} do vi phạm quy chế hoạt động.`;
}
