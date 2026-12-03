export type ConductRole = 'PASSENGER' | 'DRIVER';

type RuleEntry = readonly [code: string, role: ConductRole | 'BOTH', title: string, points: number, guidance: string];

function topic(id: string, label: string, entries: readonly RuleEntry[]) {
  return { id, label, rules: entries.map(([code, role, title, points, guidance]) => ({ code, role, title, points, guidance, topicLabel: label })) };
}

export const CONDUCT_TOPICS = [
  topic('PICKUP', 'Đón khách và đúng giờ', [
    ['P01', 'PASSENGER', 'Không có mặt tại điểm đón', 2,
      'Áp dụng khi lượt đặt đã được xác nhận, tài xế đã đến đúng điểm và đúng giờ đã hẹn, đã liên hệ nhưng khách không có mặt và không có lý do được chấp nhận. Đối chiếu mốc đến, điểm hẹn và trao đổi hai bên; một báo cáo vắng mặt chưa đủ để kết luận.'],
    ['P02', 'PASSENGER', 'Cố tình gây chậm đón', 1,
      'Áp dụng khi khách đã biết giờ hẹn nhưng cố tình kéo dài việc lên xe hoặc làm gián đoạn việc đón. Đối chiếu trao đổi và mốc thời gian để phân biệt với chậm do sự cố ngoài ý muốn. Không áp dụng thêm P01 cho cùng lần đón.'],
    ['D01', 'DRIVER', 'Không đến đón hoặc bỏ khách', 2,
      'Xác minh lượt đặt đã được chấp nhận và khách sẵn sàng tại điểm hẹn, nhưng tài xế không đến hoặc rời đi mà không có lý do được chấp nhận. Đối chiếu mốc hành trình và trao đổi, đồng thời kiểm tra lịch sử cơ chế cũ để tránh phạt hai lần.'],
    ['D02', 'DRIVER', 'Đến đón muộn do lỗi tài xế', 1,
      'So sánh giờ đón đã hẹn với thời điểm đến thực tế, xác minh nguyên nhân thuộc trách nhiệm tài xế và ảnh hưởng đến khách. ETA dự kiến, kẹt xe hoặc thời tiết riêng lẻ không đủ để kết luận vi phạm.'],
  ]),
  topic('TRIP_CHANGES', 'Hủy chuyến và thay đổi hành trình', [
    ['P03', 'PASSENGER', 'Hủy nhằm né trách nhiệm', 2,
      'Đối chiếu thời điểm, lý do hủy và trao đổi để xác minh việc khách lạm dụng thao tác hủy nhằm né trách nhiệm và gây ảnh hưởng. Không xử lý chỉ vì khách sử dụng quyền hủy hợp lệ, kể cả trường hợp tài xế trễ 15 phút.'],
    ['P05', 'PASSENGER', 'Ép thay đổi chỗ hoặc hành trình', 2,
      'Áp dụng khi khách tiếp tục gây sức ép để thêm người, thêm hành lý hoặc đổi tuyến sau khi yêu cầu đã bị từ chối. Đối chiếu thông tin lúc đặt và phản hồi của tài xế; một đề nghị lịch sự hoặc thay đổi có đồng thuận không phải vi phạm.'],
    ['D03', 'DRIVER', 'Hủy hoặc ép khách hủy để né trách nhiệm', 2,
      'Kiểm tra lý do hủy, người thao tác và trao đổi để xác minh tài xế cố ý hủy hoặc ép khách hủy nhằm né trách nhiệm. Không cộng thêm D01 cho cùng hành vi bỏ khách; đối chiếu cả xử lý theo cơ chế cũ.'],
  ]),
  topic('PAYMENT', 'Thanh toán', [
    ['P06', 'PASSENGER', 'Gian dối về thanh toán', 4,
      'Áp dụng khi có căn cứ khách cố tình làm giả hoặc dùng lại xác nhận thanh toán để khiến tài xế tin rằng chuyến đã được trả tiền. Đối chiếu bằng chứng với khoản cước đã chốt và thông tin thực nhận; trạng thái chưa thu hoặc giao dịch đang chờ không đủ để kết luận.'],
    ['D05', 'DRIVER', 'Ép thu vượt tiền đã chốt', 4,
      'Đối chiếu cước đã chốt, khoản tài xế yêu cầu và trao đổi để xác minh có hành vi ép khách trả phần vượt thỏa thuận. Thắc mắc về cước chưa phải vi phạm. Quyết định trừ điểm không sửa cước hoặc xác nhận đã thu tiền.'],
  ]),
  topic('BEHAVIOR_SAFETY', 'Ứng xử và an toàn', [
    ['P04', 'PASSENGER', 'Xúc phạm, gây rối', 1,
      'Xem toàn bộ ngữ cảnh trao đổi để xác minh lời xúc phạm nhắm vào người khác hoặc hành vi gây rối chuyến đi. Phản ánh đúng quyền, góp ý hoặc đánh giá tiêu cực hợp lệ không phải căn cứ trừ điểm.'],
    ['D04', 'DRIVER', 'Xúc phạm, gây rối', 1,
      'Xác minh nội dung và ngữ cảnh lời nói hoặc hành vi của tài xế với khách. Phân biệt xúc phạm hoặc gây rối với hướng dẫn an toàn, nhắc nội quy hoặc từ chối hợp lệ.'],
    ['S02', 'BOTH', 'Đe dọa, quấy rối nghiêm trọng', 4,
      'Xác minh lời đe dọa cụ thể hoặc hành vi quấy rối nghiêm trọng dựa trên nội dung, thời điểm và người liên quan. Đánh giá nhu cầu hỗ trợ an toàn theo quy trình riêng, không chờ người vi phạm hết điểm.'],
  ]),
  topic('IDENTITY_VEHICLE', 'Danh tính và phương tiện', [
    ['D06', 'DRIVER', 'Cố ý dùng sai người hoặc xe đã duyệt', 4,
      'Đối chiếu người lái và phương tiện thực tế với thông tin đã duyệt và đã công bố cho chuyến. Xác minh việc dùng sai có chủ ý; chuyển vấn đề xác minh danh tính hoặc xe sang quy trình KYC phù hợp, giữ nguyên lịch sử chuyến.'],
  ]),
  topic('PRIVACY_EVIDENCE', 'Thông tin cá nhân và bằng chứng', [
    ['S01', 'BOTH', 'Báo cáo sai, ngụy tạo bằng chứng', 4,
      'Áp dụng khi đối chiếu được tài liệu hoặc dữ kiện cho thấy người báo cố ý cung cấp thông tin sai hoặc sửa, dựng bằng chứng. Phản ánh thiếu căn cứ, nhớ nhầm hoặc bị bác không tự động là báo cáo sai.'],
    ['S03', 'BOTH', 'Xâm phạm thông tin cá nhân', 4,
      'Xác minh thông tin nào bị phát tán hoặc sử dụng trái phép, ai thực hiện và trong hoàn cảnh nào. Việc cung cấp bằng chứng qua kênh hỗ trợ được phép không phải vi phạm.'],
  ]),
  topic('PROPERTY', 'Tài sản', [
    ['S04', 'BOTH', 'Cố ý làm hư hỏng tài sản', 4,
      'Xác minh tài sản bị hư hỏng, người thực hiện và căn cứ cho thấy hành vi là cố ý. Hao mòn hoặc sự cố ngoài ý muốn không đủ để áp dụng mã này; quyết định trừ điểm không xác lập khoản bồi thường.'],
  ]),
];

export const CONDUCT_RULES = CONDUCT_TOPICS.flatMap(({ rules }) => rules);

export function conductBalance(delta: number) {
  return Math.max(0, Math.min(12, 12 + delta));
}
