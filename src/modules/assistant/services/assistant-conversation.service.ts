import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { AssistantConversation, AssistantTurnInput, AssistantTurnResult } from '../assistant-chat.dto';
import { AssistantInterpretationClient, AssistantField, InterpretationResult } from './assistant-interpretation.client';
import { AssistantSession, AssistantSessionService } from './assistant-session.service';
import { AssistantSearchService } from './assistant-search.service';
import { AssistantBookingReadService, BookingReadScope } from './assistant-booking-read.service';
import type { AssistantSearchState } from './assistant-search.service';
import { answerAssistantResultQuestion } from './assistant-result-details';
import { AssistantPolicyService } from './assistant-policy.service';

const questions: Record<AssistantField, string> = {
  PICKUP: 'Bạn muốn đón ở đâu?',
  DESTINATION: 'Bạn muốn đến đâu?',
  DEPARTURE: 'Bạn muốn đi ngày nào, lúc mấy giờ?',
  SEATS: 'Bạn cần bao nhiêu ghế?',
};

const assistantHelp = 'Chào bạn! Mình có thể tìm ghế, xem chuyến sắp tới, xem lịch sử chuyến đi và hướng dẫn đặt chỗ trên RouteShare. Bạn muốn mình giúp việc gì?';

function normalizeQuestion(text?: string) {
  return text?.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim() ?? '';
}

function personalTripQuestion(text?: string): BookingReadScope | undefined {
  const value = normalizeQuestion(text);
  if (/\b(chuyen|lich|dang ky)\b.*\bdinh ky\b/.test(value) &&
      (/\b(sap toi|cua toi|cua minh|da dang ky)\b/.test(value) ||
        /^(?:toi|minh|xem|cho toi xem|cho minh xem)\b/.test(value))) return 'RECURRING';
  if (/^(?:toi|minh) (?:co|sap co) .*chuyen.*(?:sap toi|hay khong|khong)$/.test(value) ||
      /^sap toi (?:toi|minh) co .*chuyen/.test(value)) return 'UPCOMING';
}

function appHelp(text?: string): string | undefined {
  const value = text?.toLocaleLowerCase('vi').trim().replace(/[.!?]+$/, '').trim();
  if (!value) return;
  if (/^(?:xin chào|chào|chào bạn|hello|hi|hey|bạn có thể giúp gì được cho tôi|bạn có thể giúp gì cho tôi|bạn làm được gì|bạn giúp được gì|bạn là ai)$/.test(value)) {
    return assistantHelp;
  }
  if (/^(?:cảm ơn|cảm ơn bạn|cám ơn|cám ơn bạn|thanks)$/.test(value)) {
    return 'Không có gì! Khi cần tìm chuyến trên RouteShare, cứ nhắn mình nhé.';
  }
  if (/^(?:app gi day|app gi vay|app nay la gi|ung dung nay lam gi|routeshare la gi|routeshare nay la app gi(?: vay)?|routeshare dung de lam gi)$/.test(normalizeQuestion(text))) {
    return 'RouteShare giúp bạn tìm ghế trống trên chuyến tài xế đã lên lịch và chia sẻ chi phí chuyến đi với tài xế theo chặng bạn đi. Bạn có thể tìm chuyến lẻ, đăng ký đi định kỳ và theo dõi các đặt chỗ trong app.';
  }
  if (/^(?:cách đặt chỗ|cách đặt chuyến|đặt chỗ thế nào|đặt chuyến như thế nào|làm sao để đặt chỗ|hướng dẫn(?: tôi| mình)? đặt (?:chỗ|chuyến)(?: đi| với| nhé)?)$/.test(value)) {
    return 'Bạn cho mình điểm đón, điểm đến, ngày giờ và số ghế. Khi có kết quả, chọn chuyến để xem giá và chặng đón–trả rồi xác nhận đặt chỗ. Bạn muốn mình tìm chuyến cho bạn không?';
  }
}

function routePoint(search: AssistantSearchState | undefined, field: 'PICKUP' | 'DESTINATION') {
  const place = search?.confirmed[field];
  if (!place) return undefined;
  const label = place.shortLabel?.trim() || place.label;
  const detail = [place.district, place.city].filter(Boolean).join(', ') ||
    (place.label !== label ? place.label : undefined);
  return { label, detail, latitude: place.latitude, longitude: place.longitude };
}

function publicConversation({ id, messages, draft, search, bookingRead, pendingField }: AssistantSession): AssistantConversation {
  const page = bookingRead?.page;
  // Redis Lua cjson can re-encode an empty array as an object.
  const matches = search?.resultSet?.results;
  return {
    id, messages, criteria: { ...draft, pickup: routePoint(search, 'PICKUP'), destination: routePoint(search, 'DESTINATION') },
    choiceId: search?.choice?.id, placeChoices: search?.choice?.options,
    resultSetId: search?.resultSet?.id,
    results: search?.resultSet
      ? (Array.isArray(matches) ? matches : []).map(match => ({
          ...match,
          routeStops: Array.isArray(match.routeStops)
            ? match.routeStops.filter(stop => typeof stop === 'string')
            : [],
        }))
      : undefined,
    bookingReadPrompt: bookingRead?.prompt,
    bookingReadPage: page && { scope: page.scope, items: Array.isArray(page.items) ? page.items : [],
      recurringItems: Array.isArray(page.recurringItems) ? page.recurringItems : undefined, nextId: page.next?.id },
    awaitingSearchAnswer: Boolean(!bookingRead && (search?.choice || pendingField)),
  };
}

@Injectable()
export class AssistantConversationService {
  constructor(
    private readonly config: ConfigService,
    private readonly sessions: AssistantSessionService,
    private readonly interpreter: AssistantInterpretationClient,
    private readonly search: AssistantSearchService,
    private readonly bookingReads: AssistantBookingReadService,
    private readonly policy: AssistantPolicyService,
  ) {}

  private assertEnabled() {
    if (this.config.get<boolean>('ASSISTANT_CHAT_ENABLED') !== true) {
      throw new ServiceUnavailableException('Trợ lý AI hiện chưa khả dụng.');
    }
  }

  async open(owner: string): Promise<AssistantConversation> {
    this.assertEnabled();
    return publicConversation(await this.sessions.open(owner));
  }

  async get(owner: string, id: string): Promise<AssistantConversation> {
    this.assertEnabled();
    return publicConversation(await this.sessions.get(owner, id));
  }

  async send(owner: string, input: AssistantTurnInput): Promise<AssistantTurnResult> {
    this.assertEnabled();
    const text = input.text?.trim();
    const hasSelection = Boolean(input.choiceId && input.placeId);
    const opensRead = input.action === 'VIEW_UPCOMING' || input.action === 'VIEW_HISTORY';
    if (Number(Boolean(text)) + Number(hasSelection) + Number(Boolean(input.action)) !== 1 ||
        (!hasSelection && (input.choiceId || input.placeId)) ||
        (input.action ? (opensRead === Boolean(input.actionId)) : Boolean(input.actionId))) {
      throw new BadRequestException('Vui lòng nhập tin nhắn hoặc chọn một địa điểm.');
    }
    const claim = await this.sessions.claim(owner, input.conversationId, input.messageId,
      JSON.stringify(input.action ? [input.action, input.actionId] : hasSelection ? [input.choiceId, input.placeId] : [text]));
    if (claim.kind === 'REPLAY') {
      return { status: 'OK', conversation: publicConversation(claim.session), reply: claim.reply };
    }
    if (claim.kind === 'LIMITED') return { status: claim.kind, retryAfter: claim.retryAfter };
    if (claim.kind !== 'CLAIMED') return { status: claim.kind };

    const session = claim.session;
    session.search ??= { confirmed: {} };
    let userText = text ?? 'Chọn địa điểm';
    let reply: string;
    try {
      const help = appHelp(text) ?? (text ? await this.policy.answer(text) : undefined);
      const requestedScope = personalTripQuestion(text);
      if (help) {
        reply = help;
      } else if (requestedScope) {
        reply = this.askBookingConsent(session, requestedScope);
      } else if (input.action) {
        const outcome = await this.readBookingTurn(owner, session, input);
        userText = outcome.label;
        reply = outcome.reply;
      } else if (hasSelection) {
        const selected = session.search.choice?.options.find(option => option.placeId === input.placeId);
        if (await this.search.select(session.search, input.choiceId, input.placeId)) {
          userText = selected?.label ?? userText;
          reply = await this.progress(owner, session);
        } else {
          reply = 'Lựa chọn địa điểm đã thay đổi hoặc chưa có tọa độ. Vui lòng chọn lại.';
        }
      } else {
        const resultSet = !session.bookingRead && !session.pendingField ? session.search.resultSet : undefined;
        const matches = Array.isArray(resultSet?.results) ? resultSet.results : [];
        const pendingResultAnswer = resultSet && session.search.detailQuestion?.resultSetId === resultSet.id;
        const explicitResultQuestion = /^chuyến\s+(?:(?:số|thứ)\s+)?\d+\s/i.test(text);
        const directAnswer = matches.length && (explicitResultQuestion || (pendingResultAnswer && /^\d+[.!?]?$/.test(text)))
          ? answerAssistantResultQuestion(session.search, text) : undefined;
        if (directAnswer) {
          reply = directAnswer;
        } else {
        delete session.search.detailQuestion;
        const seats = session.pendingField === 'SEATS' && /^[1-4]$/.test(text) ? Number(text) : undefined;
        const interpretation: InterpretationResult = seats
          ? { status: 'INTERPRETED', intent: 'SEARCH_TRIPS', patch: { seatsNeeded: seats } }
          : await this.interpreter.interpret({
            text,
            activeIntent: session.intent,
            pendingField: session.pendingField,
            draft: session.draft,
            ...(matches.length ? {
              currentResults: matches.slice(0, 10).map((match, index) => ({
                number: index + 1, driverName: match.driverName?.slice(0, 120), pickupTime: match.plannedPickupTime,
              })),
              recentUserTurns: session.messages.filter(message => message.role === 'user')
                .slice(-3).map(message => message.text.slice(0, 250)),
              lastDiscussedResult: session.search.lastDiscussedResult?.resultSetId === resultSet?.id
                ? session.search.lastDiscussedResult?.number : undefined,
            } : {}),
            vietnamNow: new Date(Date.now() + 7 * 3600000).toISOString().replace('Z', '+07:00'),
          });
        if (interpretation.status === 'INTERPRETED' && interpretation.intent === 'RESULT_DETAILS') {
          reply = matches.length
            ? answerAssistantResultQuestion(session.search, text, interpretation.resultQuestion)
              ?? 'Bạn muốn hỏi chuyến số mấy?'
            : 'Mình chưa có danh sách chuyến để đối chiếu. Bạn muốn tìm chuyến theo tuyến nào?';
        } else {
          const fallback = matches.length && (interpretation.status === 'UNAVAILABLE' || interpretation.status === 'OUT_OF_SCOPE')
            ? answerAssistantResultQuestion(session.search, text) : undefined;
          reply = fallback ?? await this.followUp(owner, session, interpretation);
        }
        }
      }
    } catch {
      reply = 'Chưa thể tra cứu ngay. Bạn có thể thử lại hoặc mở Tìm chuyến.';
    }
    session.messages = [...session.messages,
      { id: input.messageId, role: 'user' as const, text: userText },
      { id: `${input.messageId}-reply`, role: 'assistant' as const, text: reply },
    ].slice(-12);
    session.processed[input.messageId] = { fingerprint: claim.fingerprint, reply };
    const processed = Object.keys(session.processed);
    if (processed.length > 40) delete session.processed[processed[0]];
    if (!await this.sessions.finish(owner, session, claim.token)) return { status: 'STALE' };
    return { status: 'OK', conversation: publicConversation(session), reply };
  }

  private async followUp(owner: string, session: AssistantSession, result: InterpretationResult): Promise<string> {
    if (result.status === 'UNAVAILABLE') {
      const pending = session.pendingField;
      return pending && !session.bookingRead
        ? `Mình chưa hiểu câu vừa rồi. ${questions[pending]}`
        : 'Mình chưa hiểu câu vừa rồi. Bạn có thể diễn đạt lại hoặc chọn một mục bên dưới. Bạn muốn mình giúp gì tiếp?';
    }
    if (result.status === 'OUT_OF_SCOPE') return assistantHelp;
    if (result.status === 'AMBIGUOUS') {
      if (result.reason === 'AMBIGUOUS_INTENT') {
        return 'Bạn muốn tìm chuyến, xem chuyến sắp tới hay xem lịch sử?';
      }
      const field = result.reason === 'AMBIGUOUS_PICKUP' ? 'PICKUP'
        : result.reason === 'AMBIGUOUS_DESTINATION' ? 'DESTINATION' : 'DEPARTURE';
      const patch = result.patch ?? {};
      session.intent = 'SEARCH_TRIPS';
      session.pendingField = field;
      delete session.bookingRead;
      delete session.search.choice;
      delete session.search.resultSet;
      if (field === 'PICKUP' || (patch.pickupText && patch.pickupText !== session.draft.pickupText)) {
        delete session.search.confirmed.PICKUP;
      }
      if (field === 'DESTINATION' || (patch.destinationText && patch.destinationText !== session.draft.destinationText)) {
        delete session.search.confirmed.DESTINATION;
      }
      const { departureShiftMinutes: _shift, ...clearFields } = patch;
      session.draft = { ...session.draft, ...clearFields };
      if (field === 'PICKUP') delete session.draft.pickupText;
      if (field === 'DESTINATION') delete session.draft.destinationText;
      if (field === 'DEPARTURE') {
        delete session.draft.departureText;
        delete session.search.resolvedDeparture;
      }
      return questions[field];
    }
    if (result.intent === 'APP_HELP') return this.policy.answerTopic(result.helpTopic);
    if (result.intent === 'RESULT_DETAILS') return 'Bạn muốn hỏi chuyến số mấy?';
    if (result.intent !== 'SEARCH_TRIPS') {
      const scope = result.intent === 'VIEW_UPCOMING' ? 'UPCOMING'
        : result.intent === 'VIEW_RECURRING' ? 'RECURRING' : 'HISTORY';
      return this.askBookingConsent(session, scope);
    }
    delete session.bookingRead;
    session.intent = result.intent;
    const { departureShiftMinutes, ...patch } = result.patch;
    const state = session.search;
    if (patch.pickupText && patch.pickupText !== session.draft.pickupText) delete state.confirmed.PICKUP;
    if (patch.destinationText && patch.destinationText !== session.draft.destinationText) delete state.confirmed.DESTINATION;
    if (Object.keys(patch).length || departureShiftMinutes !== undefined) {
      delete state.choice;
      delete state.resultSet;
    }
    session.draft = { ...session.draft, ...patch };
    if (departureShiftMinutes !== undefined) {
      const current = state.resolvedDeparture?.epoch;
      if (current) {
        const shifted = new Date(current + (departureShiftMinutes + 420) * 60000);
        session.draft.departureText = `${shifted.toISOString().slice(0, 16)}+07:00`;
      } else if (!patch.departureText) {
        delete session.draft.departureText;
      }
    }
    return this.progress(owner, session);
  }

  private async progress(owner: string, session: AssistantSession): Promise<string> {
    const outcome = await this.search.progress(owner, session.draft, session.search);
    session.pendingField = outcome.pendingField;
    return outcome.reply;
  }

  private askBookingConsent(session: AssistantSession, scope: BookingReadScope): string {
    if (session.search) delete session.search.detailQuestion;
    session.bookingRead = { prompt: { id: randomUUID(), scope } };
    if (scope === 'RECURRING') {
      return 'Bạn có đồng ý hiển thị các đăng ký định kỳ và ngày đã có đặt chỗ sắp tới của mình trong chat không?';
    }
    return scope === 'UPCOMING'
      ? 'Bạn có đồng ý hiển thị các đặt chỗ sắp tới của mình trong chat không?'
      : 'Bạn có đồng ý hiển thị lịch sử đặt chỗ của mình trong chat không?';
  }

  private async readBookingTurn(owner: string, session: AssistantSession, input: AssistantTurnInput) {
    if (input.action === 'VIEW_UPCOMING' || input.action === 'VIEW_HISTORY') {
      const upcoming = input.action === 'VIEW_UPCOMING';
      return {
        label: upcoming ? 'Chuyến sắp tới' : 'Xem lịch sử',
        reply: this.askBookingConsent(session, upcoming ? 'UPCOMING' : 'HISTORY'),
      };
    }
    const state = session.bookingRead;
    const prompt = state?.prompt;
    const current = state?.page;
    if (input.action === 'DISMISS_BOOKING_READ' && prompt?.id === input.actionId) {
      delete session.bookingRead;
      return { label: 'Không đồng ý', reply: 'Bạn có thể tiếp tục tìm chuyến trong chat.' };
    }
    const consent = input.action === 'ACCEPT_BOOKING_READ' && prompt?.id === input.actionId;
    const next = input.action === 'NEXT_BOOKINGS' && current?.next?.id === input.actionId;
    if (!consent && !next) {
      return { label: 'Chọn danh sách', reply: 'Lựa chọn đã thay đổi. Vui lòng mở lại danh sách.' };
    }
    const scope = consent ? prompt.scope : current.scope;
    const cursor = next ? current.next.cursor : undefined;
    const recurring = scope === 'RECURRING' ? await this.bookingReads.recurring(owner, cursor) : undefined;
    const page = recurring ?? await this.bookingReads.page(owner, scope, cursor);
    session.bookingRead = {
      page: { scope, items: page.items, recurringItems: recurring?.recurringItems,
        next: page.cursor ? { id: randomUUID(), cursor: page.cursor } : undefined },
    };
    return {
      label: consent ? 'Đồng ý' : 'Xem thêm',
      reply: recurring?.reply ?? (scope === 'UPCOMING'
        ? (page.items.length ? 'Đây là các đặt chỗ sắp tới của bạn.' : 'Bạn chưa có đặt chỗ sắp tới.')
        : (page.items.length ? 'Đây là lịch sử đặt chỗ của bạn.' : 'Bạn chưa có lịch sử đặt chỗ.')),
    };
  }
}
