import { Injectable } from '@nestjs/common';
import { SettingsService } from '../../settings/services/settings.service';
import { SETTINGS_REGISTRY } from '../../settings/settings.registry';
import type { AssistantHelpTopic } from './assistant-interpretation.client';

const guidance: Partial<Record<AssistantHelpTopic, string>> = {
  OVERVIEW: 'RouteShare giúp bạn tìm ghế trống trên chuyến tài xế đã lên lịch và chia sẻ chi phí chuyến đi với tài xế theo chặng bạn đi. Bạn có thể tìm chuyến lẻ hoặc đăng ký đi định kỳ.',
  BOOKING: `**1. Nhập tiêu chí tìm chuyến:** điểm đón, điểm đến, ngày giờ và số ghế.
**2. Chọn chuyến phù hợp:** kiểm tra chặng đón–trả và giá tạm tính.
**3. Xác nhận đặt chỗ** trên màn hình đặt chỗ.`,
  APPROVAL: 'Với chuyến cần tài xế duyệt, đặt chỗ chờ tài xế chấp nhận và chưa giữ ghế. Bạn có thể theo dõi trạng thái trong Chuyến của tôi.',
  RECURRING: `**Chuyến định kỳ** đi theo lịch lặp của tài xế.
- **Đăng ký:** chọn các ngày được mở. Số ghế còn tùy từng chuyến.
- **Theo dõi:** mở **Chuyến sắp tới** để xem những ngày bạn đã có đặt chỗ.`,
  COST_SHARING: `**Cách tính chi phí đi chung**
- Chi phí từng đoạn được chia giữa các hành khách có mặt trên đoạn đó.
- Phí nền tảng được cộng trước khi áp dụng ưu đãi do tài xế tài trợ.
- Bạn có thể xem số tiền ước tính trên màn đặt chỗ.`,
  DRIVER_ONBOARDING: `**1. Đăng ký tài xế và thêm xe**
Mở Đăng chuyến → Đăng ký làm tài xế. Điền thông tin, gửi CCCD, giấy phép lái xe và giấy tờ xe. Theo dõi kết quả xét duyệt trong hồ sơ tài xế.

**2. Mở ví tài xế**
Khi hồ sơ tài xế được duyệt, mở mục **Ví** trong ứng dụng và chọn **Mở ví**.

**3. Nạp ví bằng VietQR qua payOS**
Trong **Ví → Nạp tiền**, nhập số tiền và tạo mã VietQR. Mở ứng dụng ngân hàng để quét mã và thanh toán. Chờ payOS xác nhận rồi kiểm tra số dư khả dụng. Nếu còn phí nền tảng chưa thanh toán, tiền nạp sẽ trả phần phí đó trước.

**4. Đăng chuyến**
Bạn cần có xe đã duyệt đang hoạt động và ít nhất **50.000 xu số dư khả dụng**. Mở **Đăng chuyến**, chọn xe và kiểm tra bản xem trước trước khi xác nhận.`,
  DRIVER_PUBLISHING: `**1. Kiểm tra điều kiện:** Hồ sơ tài xế và xe đã được duyệt, xe đang hoạt động, ví đã mở và có ít nhất **50.000 xu khả dụng**.
**2. Nhập thông tin:** Chọn chuyến lẻ hoặc định kỳ, điểm đi và đến, giờ khởi hành, số ghế, mức chia sẻ theo km và cách duyệt đặt chỗ.
**3. Xem trước và xác nhận:** Kiểm tra lộ trình, điểm nghỉ nếu có và từng ngày trong đợt định kỳ. Hệ thống kiểm tra giờ khởi hành và trùng lịch của tài xế hoặc xe.`,
  DRIVER_FEE_BALANCE: `**Số dư tối thiểu để đăng chuyến: 50.000 xu khả dụng.**
- Mở mục **Ví** để kiểm tra số dư khả dụng. Khoản đang giữ cho yêu cầu rút không tính vào số dư này.
- Nếu thiếu, chọn **Nạp tiền**. Nếu còn phí nền tảng chưa thanh toán, phần phí đó được trừ trước khi số còn lại vào số dư khả dụng.`,
  DRIVER_FEE_TOPUP: `**1. Mở Ví → Nạp tiền.** Nếu chưa có ví, chọn **Mở ví** trước.
**2. Nhập số tiền.** Kiểm tra khoản phí còn nợ và số dự kiến được cộng vào số dư, rồi tạo mã **VietQR qua payOS**.
**3. Quét mã bằng ứng dụng ngân hàng** và kiểm tra thông tin trước khi chuyển.
**4. Theo dõi kết quả** trong lịch sử ví. Khi payOS xác nhận, hệ thống thanh toán phí còn nợ trước rồi cộng phần còn lại. Để đăng chuyến, kiểm tra ví đã có ít nhất **50.000 xu khả dụng**.`,
};
const settingsTopics: Record<string, AssistantHelpTopic> = {
  'phí nền tảng': 'PLATFORM_FEE',
  'bán kính tìm chuyến': 'SEARCH_RADIUS',
  'thời gian chờ tối đa tại điểm dừng': 'STOP_WAIT',
  'thời gian đăng chuyến tối thiểu': 'DEPARTURE_LEAD',
};

@Injectable()
export class AssistantPolicyService {
  constructor(private readonly settings: SettingsService) {}

  async answer(text?: string): Promise<string | undefined> {
    const question = text?.normalize('NFC').toLocaleLowerCase('vi').trim().replace(/[.!?]+$/, '').trim();
    if (!question) return;
    if (/^(?:chuyến đi định kỳ là gì|chuyến định kỳ là gì|đăng ký định kỳ là gì)$/.test(question)) {
      return this.answerTopic('RECURRING');
    }
    const topic = /^(?:(?:còn|cho mình hỏi|cho tôi hỏi)\s+)?(phí nền tảng|bán kính tìm chuyến|thời gian chờ tối đa tại điểm dừng|thời gian đăng chuyến tối thiểu)\s*(?:(?:hiện tại|mặc định|tối đa)\s*)?(?:(?:là\s*)?bao nhiêu)?$/.exec(question)?.[1];
    if (!topic) return;
    return this.answerTopic(settingsTopics[topic]);
  }

  async answerTopic(topic: AssistantHelpTopic): Promise<string> {
    const article = guidance[topic];
    if (article) return article;
    if (topic === 'UNKNOWN') {
      return 'Mình chưa có hướng dẫn đã xác nhận cho câu này. Bạn muốn hỏi về đặt chỗ, đăng ký tài xế, đăng chuyến, ví phí hay chuyến định kỳ?';
    }
    try {
      const { values: config, updatedAt } = await this.settings.getAppSettingsSnapshot();
      const source = (field: keyof typeof SETTINGS_REGISTRY) => {
        const updated = updatedAt.get(SETTINGS_REGISTRY[field].key);
        if (!updated) return 'Nguồn: cấu hình mặc định của RouteShare, chưa có giá trị lưu riêng.';
        const parts = new Intl.DateTimeFormat('vi-VN', {
          timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
          hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).formatToParts(updated);
        const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value;
        return `Nguồn: cấu hình RouteShare. Cập nhật lúc ${part('hour')}:${part('minute')}, ${part('day')} Th${part('month')} ${part('year')}.`;
      };
      switch (topic) {
        case 'PLATFORM_FEE':
          return `Phí nền tảng hiện áp dụng cho chuyến đăng mới là ${config.platformFeePercent.toLocaleString('vi-VN')}% trên phần chi phí chia sẻ của đặt chỗ. Phí được cộng trước khi trừ ưu đãi do tài xế tài trợ. Chuyến đã đăng giữ mức phí lúc đăng. ${source('platformFeePercent')}`;
        case 'SEARCH_RADIUS':
          return `Bán kính tìm chuyến mặc định là ${config.defaultSearchRadiusMeters.toLocaleString('vi-VN')} m và giới hạn cố định là ${config.maxSearchRadiusMeters.toLocaleString('vi-VN')} m. ${source('defaultSearchRadiusMeters')}`;
        case 'STOP_WAIT':
          return `Khi đăng chuyến mới, thời gian chờ tối đa mỗi điểm dừng là ${config.maxStopWaitMinutes} phút. ${source('maxStopWaitMinutes')}`;
        case 'DEPARTURE_LEAD':
          return `Bạn cần đăng chuyến trước giờ khởi hành ít nhất ${config.minDepartureLeadMinutes} phút. ${source('minDepartureLeadMinutes')}`;
      }
      return 'Mình chưa có thông tin đã xác nhận về mục này.';
    } catch {
      return 'Mình chưa đọc được cấu hình RouteShare hiện tại. Bạn thử lại sau nhé.';
    }
  }

}
