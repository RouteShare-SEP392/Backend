import { Injectable } from '@nestjs/common';
import { SettingsService } from '../../settings/services/settings.service';
import { SETTINGS_REGISTRY } from '../../settings/settings.registry';
import type { AssistantHelpTopic } from './assistant-interpretation.client';

const guidance: Partial<Record<AssistantHelpTopic, string>> = {
  OVERVIEW: 'RouteShare giúp bạn tìm ghế trống trên chuyến tài xế đã lên lịch và chia sẻ chi phí chuyến đi với tài xế theo chặng bạn đi. Bạn có thể tìm chuyến lẻ hoặc đăng ký đi định kỳ.',
  BOOKING: 'Bạn cho mình điểm đón, điểm đến, ngày giờ và số ghế. Chọn chuyến phù hợp, kiểm tra chặng đón–trả và giá tạm tính rồi xác nhận trên màn đặt chỗ.',
  APPROVAL: 'Với chuyến cần tài xế duyệt, đặt chỗ chờ tài xế chấp nhận và chưa giữ ghế. Bạn có thể theo dõi trạng thái trong Chuyến của tôi.',
  RECURRING: 'Chuyến định kỳ theo lịch lặp của tài xế. Bạn chọn ngày được mở để đăng ký. Đăng ký không đảm bảo có ghế mỗi ngày. Mục Chuyến sắp tới hiển thị những ngày bạn đã có đặt chỗ.',
  COST_SHARING: 'Chi phí được chia giữa các hành khách có mặt trên từng đoạn bạn đi. Màn đặt chỗ hiển thị giá ước tính. Phí nền tảng được cộng trước khi áp dụng ưu đãi do tài xế tài trợ.',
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
    const question = text?.normalize('NFC').toLocaleLowerCase('vi').trim().replace(/[.!?]+$/, '');
    if (!question) return;
    if (/^(?:chuyến đi định kỳ là gì|chuyến định kỳ là gì|đăng ký định kỳ là gì)$/.test(question)) {
      return this.answerTopic('RECURRING');
    }
    const topic = /^(?:(?:cho mình hỏi|cho tôi hỏi)\s+)?(phí nền tảng|bán kính tìm chuyến|thời gian chờ tối đa tại điểm dừng|thời gian đăng chuyến tối thiểu)\s*(?:(?:hiện tại|mặc định|tối đa)\s*)?(?:(?:là\s*)?bao nhiêu)?$/.exec(question)?.[1];
    if (!topic) return;
    return this.answerTopic(settingsTopics[topic]);
  }

  async answerTopic(topic: AssistantHelpTopic): Promise<string> {
    const article = guidance[topic];
    if (article) return article;
    if (topic === 'UNKNOWN') {
      return 'Mình chưa có hướng dẫn đã xác nhận cho câu này. Bạn muốn hỏi về cách đặt chỗ, chuyến định kỳ hay chi phí đi chung?';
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
        return `Nguồn: cấu hình RouteShare. Cập nhật lần cuối lúc ${part('hour')}:${part('minute')}, ${part('day')} Th${part('month')} ${part('year')} (giờ Việt Nam).`;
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
