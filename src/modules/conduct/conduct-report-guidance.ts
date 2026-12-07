import { ConductRole, CONDUCT_RULES } from './conduct-policy';

type IssueGuidance = { codes: readonly string[]; note: string };

const EITHER_NO_SHOW = ['P01', 'D01'] as const;
const GUIDANCE = new Map<string, IssueGuidance>([
  ['driver_no_show', { codes: ['D01'], note: 'Kiểm tra giờ và điểm hẹn, lượt đặt đã xác nhận, mốc hành trình và xử lý tài xế theo cơ chế cũ.' }],
  ['passenger_no_show', { codes: ['P01'], note: 'Kiểm tra tài xế đã đến đúng điểm, đúng giờ và đã liên hệ. Mốc báo vắng không chứng minh khách có lỗi.' }],
  ['wrong_pickup', { codes: EITHER_NO_SHOW, note: 'Đối chiếu điểm đã hẹn và nơi hai bên thực tế chờ. Lệch vị trí hoặc hiểu nhầm chưa đủ căn cứ.' }],
  ['pickup_delay', { codes: ['P02', 'D02'], note: 'So sánh giờ hẹn, mốc đến và trao đổi. Xác minh nguyên nhân chậm và người chịu trách nhiệm.' }],
  ['pickup_contact_failed', { codes: EITHER_NO_SHOW, note: 'Không gọi được chưa đủ căn cứ. Đối chiếu điểm, giờ hẹn và việc có mặt của hai bên.' }],
  ['disputed_boarding', { codes: [], note: 'Kiểm tra mốc xác thực lên xe. Không quy lỗi từ một trạng thái đang bị tranh chấp.' }],
  ['disputed_absence', { codes: [], note: 'Kiểm tra lại báo vắng và phản hồi hai bên. Chưa dùng báo vắng đang tranh chấp để kết luận P01.' }],
  ['wrong_dropoff', { codes: [], note: 'Đối chiếu điểm xuống đã hẹn và thực tế. Bộ mã hiện tại chưa có mã riêng cho trả sai điểm.' }],
  ['cash_difference', { codes: ['D05'], note: 'Chỉ xét D05 nếu có căn cứ tài xế ép thu vượt cước đã chốt, không suy từ chênh lệch số tiền.' }],
  ['receipt_state', { codes: [], note: 'Đối chiếu xác nhận thực nhận và chứng từ. Trạng thái thu tiền sai không tự chứng minh gian dối hay ép thu.' }],
  ['unpaid_fare', { codes: ['P06'], note: 'Chỉ xét P06 nếu có chứng cứ khách cố tình giả mạo hoặc dùng lại xác nhận thanh toán. Chưa thu tiền không phải căn cứ trừ điểm.' }],
  ['left_item', { codes: [], note: 'Hỗ trợ tìm hoặc trả đồ. Thất lạc không đủ căn cứ áp S04 (cố ý làm hư hỏng tài sản).' }],
  ['found_item', { codes: [], note: 'Hỗ trợ trả đồ; không suy ra vi phạm.' }],
  ['unsafe_driving', { codes: [], note: 'Ưu tiên xác minh an toàn. Bộ mã hiện tại chưa có mã riêng cho lái xe nguy hiểm.' }],
  ['accident', { codes: [], note: 'Ưu tiên hỗ trợ an toàn. Tai nạn không tự xác lập hành vi cố ý làm hư hỏng tài sản.' }],
  ['unsafe_vehicle', { codes: [], note: 'Ưu tiên kiểm tra an toàn/KYC. Xe không an toàn không đồng nghĩa cố ý dùng sai xe đã duyệt (D06).' }],
  ['offensive_behavior', { codes: ['P04', 'D04'], note: 'Đọc toàn bộ ngữ cảnh và xác minh ai có hành vi xúc phạm. Phản ánh hoặc góp ý hợp lệ không phải lỗi.' }],
  ['harassment', { codes: ['S02'], note: 'Xác minh hành vi và mức độ nghiêm trọng; xử lý nhu cầu an toàn riêng nếu có.' }],
  ['threat', { codes: ['S02'], note: 'Xác minh nội dung, thời điểm và người đe dọa; xử lý nhu cầu an toàn riêng nếu có.' }],
]);

export function conductReportGuidance(issueKey: string, reporterRole: string, bookingId: string | null, available: readonly {code:string;role:string;title:string;points:number;guidance:string;topicLabel:string}[] = CONDUCT_RULES) {
  const guidance = GUIDANCE.get(issueKey);
  const reportedRole: ConductRole | null = bookingId
    ? reporterRole === 'DRIVER' ? 'PASSENGER' : reporterRole === 'PASSENGER' ? 'DRIVER' : null
    : null;
  // This is an advisory lookup for a report about the other participant, never a finding of fault.
  const rules = reportedRole ? available.filter((rule) =>
    guidance?.codes.includes(rule.code) && (rule.role === reportedRole || rule.role === 'BOTH')) : [];
  return {
    reportedRole,
    note: guidance?.note ?? 'Không có mã gợi ý cho loại phản ánh này. Chỉ đối chiếu quy tắc khi có căn cứ cụ thể.',
    rules,
  };
}
