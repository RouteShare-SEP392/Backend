import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AssistantConversation, AssistantTurnInput, AssistantTurnResult } from '../assistant-chat.dto';
import { AssistantInterpretationClient, AssistantField, InterpretationResult } from './assistant-interpretation.client';
import { AssistantSession, AssistantSessionService } from './assistant-session.service';
import { AssistantSearchService } from './assistant-search.service';

const questions: Record<AssistantField, string> = {
  PICKUP: 'Bạn muốn đón ở đâu?',
  DESTINATION: 'Bạn muốn đến đâu?',
  DEPARTURE: 'Bạn muốn đi ngày nào, lúc mấy giờ?',
  SEATS: 'Bạn cần bao nhiêu ghế?',
};

function publicConversation({ id, messages, draft, search }: AssistantSession): AssistantConversation {
  return {
    id, messages, criteria: draft,
    choiceId: search?.choice?.id, placeChoices: search?.choice?.options,
    resultSetId: search?.resultSet?.id, results: search?.resultSet?.results,
  };
}

@Injectable()
export class AssistantConversationService {
  constructor(
    private readonly config: ConfigService,
    private readonly sessions: AssistantSessionService,
    private readonly interpreter: AssistantInterpretationClient,
    private readonly search: AssistantSearchService,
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
    if ((Boolean(text) === hasSelection) || (!hasSelection && (input.choiceId || input.placeId))) {
      throw new BadRequestException('Vui lòng nhập tin nhắn hoặc chọn một địa điểm.');
    }
    const claim = await this.sessions.claim(owner, input.conversationId, input.messageId,
      JSON.stringify(hasSelection ? [input.choiceId, input.placeId] : [text]));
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
      if (hasSelection) {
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
      return 'Danh sách chuyến trong chat chưa khả dụng. Bạn có thể xem trong Chuyến của tôi.';
    }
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
}
