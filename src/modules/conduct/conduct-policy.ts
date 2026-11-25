export type ConductRole = 'PASSENGER' | 'DRIVER';

export const CONDUCT_RULES = [
  ['P01', 'PASSENGER', 'Không có mặt tại điểm đón', 2],
  ['P02', 'PASSENGER', 'Cố tình gây chậm đón', 1],
  ['P03', 'PASSENGER', 'Hủy nhằm né trách nhiệm', 2],
  ['P04', 'PASSENGER', 'Xúc phạm, gây rối', 1],
  ['P05', 'PASSENGER', 'Ép thay đổi chỗ hoặc hành trình', 2],
  ['P06', 'PASSENGER', 'Gian dối về thanh toán', 4],
  ['D01', 'DRIVER', 'Không đến đón hoặc bỏ khách', 2],
  ['D02', 'DRIVER', 'Đến đón muộn do lỗi tài xế', 1],
  ['D03', 'DRIVER', 'Hủy hoặc ép khách hủy để né trách nhiệm', 2],
  ['D04', 'DRIVER', 'Xúc phạm, gây rối', 1],
  ['D05', 'DRIVER', 'Ép thu vượt tiền đã chốt', 4],
  ['D06', 'DRIVER', 'Cố ý dùng sai người hoặc xe đã duyệt', 4],
  ['S01', 'BOTH', 'Báo cáo sai, ngụy tạo bằng chứng', 4],
  ['S02', 'BOTH', 'Đe dọa, quấy rối nghiêm trọng', 4],
  ['S03', 'BOTH', 'Xâm phạm thông tin cá nhân', 4],
  ['S04', 'BOTH', 'Cố ý làm hư hỏng tài sản', 4],
] as const;

export function conductBalance(delta: number) {
  return Math.max(0, Math.min(12, 12 + delta));
}
