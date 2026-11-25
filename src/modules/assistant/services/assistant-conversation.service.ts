import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { AssistantConversation, AssistantTurnInput, AssistantTurnResult } from '../assistant-chat.dto';
import { AssistantInterpretationClient, AssistantField, InterpretationResult } from './assistant-interpretation.client';
import { AssistantSession, AssistantSessionService } from './assistant-session.service';
import { AssistantSearchService } from './assistant-search.service';
import { AssistantBookingReadService, BookingReadScope } from './assistant-booking-read.service';
import type { AssistantSearchState } from './assistant-search.service';

const questions: Record<AssistantField, string> = {
  PICKUP: 'Bạn muốn đón ở đâu?',
  DESTINATION: 'Bạn muốn đến đâu?',
  DEPARTURE: 'Bạn muốn đi ngày nào, lúc mấy giờ?',
  SEATS: 'Bạn cần bao nhiêu ghế?',
};

function routePoint(search: AssistantSearchState | undefined, field: 'PICKUP' | 'DESTINATION') {
  const place = search?.confirmed[field];
  if (!place) return undefined;
  const label = place.shortLabel?.trim() || place.label;
  const detail = [place.district, place.city].filter(Boolean).join(', ') ||
    (place.label !== label ? place.label : undefined);
  return { label, detail, latitude: place.latitude, longitude: place.longitude };
}

function publicConversation({ id, messages, draft, search, bookingRead }: AssistantSession): AssistantConversation {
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
    bookingReadPage: page && { scope: page.scope, items: Array.isArray(page.items) ? page.items : [], nextId: page.next?.id },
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
      if (input.action) {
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
        const seats = session.pendingField === 'SEATS' && /^[1-4]$/.test(text) ? Number(text) : undefined;
        const interpretation: InterpretationResult = seats
          ? { status: 'INTERPRETED', intent: 'SEARCH_TRIPS', patch: { seatsNeeded: seats } }
          : await this.interpreter.interpret({
            text,
            activeIntent: session.intent,
            pendingField: session.pendingField,
            draft: session.draft,
            vietnamNow: new Date(Date.now() + 7 * 3600000).toISOString().replace('Z', '+07:00'),
          });
        reply = await this.followUp(owner, session, interpretation);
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
    if (result.status === 'UNAVAILABLE') return 'Chưa thể hiểu câu này. Bạn có thể thử lại hoặc mở Tìm chuyến.';
    if (result.status === 'OUT_OF_SCOPE') return 'Mình có thể giúp bạn tìm chuyến trên RouteShare.';
    if (result.status === 'AMBIGUOUS') {
      if (result.reason === 'AMBIGUOUS_PICKUP') return questions.PICKUP;
      if (result.reason === 'AMBIGUOUS_DESTINATION') return questions.DESTINATION;
      if (result.reason === 'AMBIGUOUS_TIME') return questions.DEPARTURE;
      return 'Bạn muốn tìm chuyến, xem chuyến sắp tới hay xem lịch sử?';
    }
    if (result.intent !== 'SEARCH_TRIPS') {
      return this.askBookingConsent(session, result.intent === 'VIEW_UPCOMING' ? 'UPCOMING' : 'HISTORY');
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
    session.bookingRead = { prompt: { id: randomUUID(), scope } };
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
    const page = await this.bookingReads.page(owner, scope, next ? current.next.cursor : undefined);
    session.bookingRead = {
      page: { scope, items: page.items, next: page.cursor ? { id: randomUUID(), cursor: page.cursor } : undefined },
    };
    return {
      label: consent ? 'Đồng ý' : 'Xem thêm',
      reply: scope === 'UPCOMING'
        ? (page.items.length ? 'Đây là các đặt chỗ sắp tới của bạn.' : 'Bạn chưa có đặt chỗ sắp tới.')
        : (page.items.length ? 'Đây là lịch sử đặt chỗ của bạn.' : 'Bạn chưa có lịch sử đặt chỗ.'),
    };
  }
}
