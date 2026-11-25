import type { AssistantSearchState } from './assistant-search.service';
import type { AssistantResultQuestion } from './assistant-interpretation.client';

const clock = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function answerAssistantResultQuestion(state: AssistantSearchState, input: string, query?: AssistantResultQuestion): string | undefined {
  const text = input.normalize('NFC').toLocaleLowerCase('vi').trim();
  const { resultSet, detailQuestion } = state;
  delete state.detailQuestion;
  const followUp = detailQuestion && detailQuestion.resultSetId === resultSet?.id
    ? /^(?:chuyến\s+(?:(?:số|thứ)\s+)?)?(\d+)[.!?]?$/.exec(text)
    : null;
  const pickup = query ? query.fields.includes('PICKUP') : followUp ? detailQuestion!.pickup : /đón\s+(?:ở đâu|chỗ nào|tại đâu|chính xác ở đâu)|điểm đón/.test(text);
  const difference = query ? query.fields.includes('DIFFERENCE') : followUp ? detailQuestion!.difference : /lệch|sớm hơn|trễ hơn|muộn hơn/.test(text);
  const time = query ? query.fields.includes('TIME') : followUp ? detailQuestion!.time : /mấy giờ|lúc nào|giờ đón/.test(text);
  if (!query && !followUp && (!/chuyến|xe đó/.test(text) || !(pickup || difference || time))) return;
  const matches = Array.isArray(resultSet?.results) ? resultSet.results : [];
  if (!resultSet || !matches.length) return 'Mình chưa có danh sách chuyến để đối chiếu. Bạn muốn tìm chuyến theo tuyến nào?';
  const numbers = [...new Set(Array.from(text.matchAll(/chuyến\s+(?:(?:số|thứ)\s+)?(\d+)(?![\d:h])/g), match => Number(match[1])))];
  const number = followUp ? Number(followUp[1]) : numbers.length === 1 ? numbers[0]
    : numbers.length > 1 ? undefined : query?.number ?? (matches.length === 1 ? 1 : undefined);
  const trip = number && Number.isSafeInteger(number) ? matches[number - 1] : undefined;
  if (!trip || !number) {
    state.detailQuestion = { resultSetId: resultSet.id, pickup, time, difference };
    const options = matches.map((match, index) => {
      const pickupAt = Date.parse(match.plannedPickupTime);
      return Number.isFinite(pickupAt) ? `${index + 1} (${clock.format(pickupAt)})` : String(index + 1);
    });
    return `Bạn muốn hỏi chuyến nào? ${options.join(' · ')}. Bạn chỉ cần nhập số trên thẻ.`;
  }
  state.lastDiscussedResult = { resultSetId: resultSet.id, number };
  const parts: string[] = [];
  const epoch = Date.parse(trip.plannedPickupTime);
  if ((time || difference) && Number.isFinite(epoch)) parts.push(`Giờ đón ước tính là ${clock.format(epoch)}.`);
  if (pickup) {
    const distance = trip.nearestPickupDistanceKm;
    if (typeof distance === 'number' && Number.isFinite(distance)) {
      const place = state.confirmed.PICKUP?.label ?? 'điểm đón bạn chọn';
      parts.push(`Vị trí đón trên tuyến cách ${place} khoảng ${distance.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km. Bạn có thể mở thẻ để xem vị trí trên bản đồ.`);
    } else parts.push('Bạn có thể mở thẻ để xem vị trí đón trên bản đồ.');
  }
  if (difference) {
    const desired = state.resolvedDeparture?.epoch;
    if (desired !== undefined && Number.isFinite(epoch)) {
      const minutes = Math.round((epoch - desired) / 60000);
      parts.push(minutes === 0 ? 'Đúng giờ bạn mong muốn.'
        : `${minutes < 0 ? 'Sớm hơn' : 'Muộn hơn'} giờ bạn mong muốn khoảng ${Math.abs(minutes)} phút.`);
    } else parts.push('Mình chưa có đủ dữ liệu để tính chênh lệch giờ.');
  }
  return `Chuyến ${number}. ${parts.join(' ') || 'Mình chưa có thông tin giờ đón cho chuyến này.'}`;
}
