import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { AssistantConversation, AssistantTurnInput, AssistantTurnResult } from '../assistant-chat.dto';
import { AssistantInterpretationClient, AssistantField, InterpretationResult, PublicationPatch } from './assistant-interpretation.client';
import { AssistantSession, AssistantSessionService } from './assistant-session.service';
import { AssistantSearchService } from './assistant-search.service';
import { AssistantBookingReadService, AssistantTripRole, BookingReadScope } from './assistant-booking-read.service';
import type { AssistantSearchState } from './assistant-search.service';
import { answerAssistantResultQuestion } from './assistant-result-details';
import { AssistantPolicyService } from './assistant-policy.service';
import { AssistantDriverReadService } from './assistant-driver-read.service';
import { AssistantPublicationService } from './assistant-publication.service';

const questions: Record<AssistantField, string> = {
  PICKUP: 'Bạn muốn đón ở đâu?',
  DESTINATION: 'Bạn muốn đến đâu?',
  DEPARTURE: 'Bạn muốn đi ngày nào, lúc mấy giờ?',
  SEATS: 'Bạn cần bao nhiêu ghế?',
};

const assistantHelp = [
  'Mình là trợ lý RouteShare. Bạn có thể nhắn bằng tiếng Việt như đang trò chuyện bình thường.',
  '• Nếu bạn là hành khách, mình có thể tìm chuyến theo điểm đón, điểm đến, ngày giờ và số ghế, rồi hướng dẫn bạn xem lại và đặt chỗ.',
  '• Nếu bạn là tài xế, mình có thể kiểm tra hồ sơ và xe đã duyệt, giúp bạn soạn chuyến lẻ, thêm điểm dừng và xem lộ trình trước khi bạn xác nhận đăng.',
  '• Mình cũng có thể giải thích cách tính phí, hướng dẫn dùng app, hoặc tra cứu chuyến sắp tới và lịch sử sau khi bạn đồng ý.',
  'Bạn có thể bắt đầu bằng “Tìm hai ghế đi Biên Hòa sáng mai” hoặc “Tôi muốn đăng một chuyến đi Đà Lạt”.',
].join('\n\n');
const scopeFallback = 'Yêu cầu này nằm ngoài phạm vi hỗ trợ của mình. Mình có thể giúp bạn tìm chuyến, đăng chuyến lẻ hoặc xem các chuyến của bạn trên RouteShare.';

function normalizeQuestion(text?: string) {
  return text?.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim() ?? '';
}

function clarificationReply(text: string | undefined, session: AssistantSession): string | undefined {
  const question = normalizeQuestion(text);
  const repeat = /^(?:ha|gi co|(?:ban )?(?:noi|hoi) lai(?: di| voi| nhe)?|(?:ban )?(?:noi|hoi) gi (?:the|vay)|y ban la sao|thieu gi)$/.test(question);
  const explain = /^(?:(?:ban )?giai thich(?: cho (?:minh|toi))?(?: ro hon| them)?(?: di| voi| nhe| duoc khong)?|sao lai trung lich|tai sao (?:lai )?trung lich)$/.test(question);
  if (!repeat && !explain) return;
  const previous = session.lastSubstantiveReply ??
    [...session.messages].reverse().find(message => message.role === 'assistant')?.text;
  if (!previous) return;
  if (previous.includes('Ngày và giờ khởi hành') || previous.includes('Bạn muốn khởi hành vào ngày nào')) {
    return `${previous}\n\nBạn cho mình cả ngày đi và giờ xuất phát để kiểm tra lịch của tài xế và xe. Ví dụ: “7 giờ tối ngày mai”. Mình sẽ giữ lại những thông tin bạn đã cung cấp.`;
  }
  const conflict = /^Trùng lịch: tài xế hoặc phương tiện bận từ (.+?) đến (.+?), cần khoảng đệm (\d+) phút/.exec(previous);
  if (conflict) {
    const [, start, end, buffer] = conflict;
    return `Tài xế hoặc xe đã có chuyến từ ${start} đến ${end}. RouteShare cần cách ít nhất ${buffer} phút giữa lúc kết thúc chuyến trước và lúc bắt đầu chuyến sau. Nếu muốn đi sau chuyến này, hãy chọn giờ cách ${end} ít nhất ${buffer} phút. Bạn chỉ cần nhắn giờ hoặc ngày mới. Mình sẽ giữ các thông tin còn lại và kiểm tra lại lịch trước khi mở bản xem trước.`;
  }
  return explain ? `${previous}\n\nBạn muốn mình giải thích kỹ phần nào trong câu trên?` : previous;
}

function personalTripQuestion(text?: string): BookingReadScope | undefined {
  const value = normalizeQuestion(text);
  if (/\blich su (?:chuyen|dat cho)\b|^(?:xem )?lich su$/.test(value)) return 'HISTORY';
  if (/\bchuyen (?:di )?sap toi\b/.test(value) && !/^tim\b/.test(value)) return 'UPCOMING';
  if (/\b(chuyen|lich|dang ky)\b.*\bdinh ky\b/.test(value) &&
      (/\b(sap toi|cua toi|cua minh|da dang ky)\b/.test(value) ||
        /^(?:toi|minh|xem|cho toi xem|cho minh xem)\b/.test(value))) return 'RECURRING';
  if (/^(?:toi|minh) (?:co|sap co) .*chuyen.*(?:sap toi|hay khong|khong)$/.test(value) ||
      /^sap toi (?:toi|minh) co .*chuyen/.test(value)) return 'UPCOMING';
}

function requestedTripRole(text?: string): AssistantTripRole | undefined {
  const value = normalizeQuestion(text);
  const passenger = /\b(?:hanh khach|khach)\b/.test(value);
  const driver = /\btai xe\b|\bchuyen (?:toi |minh |da )?dang\b/.test(value);
  return passenger === driver ? undefined : passenger ? 'PASSENGER' : 'DRIVER';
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

function publicConversation({ id, messages, draft, search, bookingRead, pendingField, destination, chooseTripRole, publicationPreview, publicationDraft }: AssistantSession): AssistantConversation {
  const page = bookingRead?.page;
  // Redis Lua cjson can re-encode an empty array as an object.
  const matches = search?.resultSet?.results;
  return {
    destination,
    publicationPreview,
    chooseTripRole,
    id, messages, criteria: { ...draft, pickup: routePoint(search, 'PICKUP'), destination: routePoint(search, 'DESTINATION') },
    choiceId: publicationDraft?.choices?.id ?? search?.choice?.id,
    placeChoices: publicationDraft?.choices?.options ?? search?.choice?.options,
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
      driverItems: page.driverItems,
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
    private readonly driverRead: AssistantDriverReadService,
    private readonly publication?: AssistantPublicationService,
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
    const addsStop = Boolean(input.publicationStop && input.publicationPreviewId);
    const opensRead = input.action === 'VIEW_UPCOMING' || input.action === 'VIEW_HISTORY';
    if (Number(Boolean(text)) + Number(hasSelection) + Number(Boolean(input.action)) + Number(addsStop) !== 1 ||
        (!addsStop && (input.publicationStop || input.publicationPreviewId)) ||
        (!hasSelection && (input.choiceId || input.placeId)) ||
        (input.action ? (opensRead === Boolean(input.actionId)) : Boolean(input.actionId))) {
      throw new BadRequestException('Vui lòng nhập tin nhắn hoặc chọn một địa điểm.');
    }
    const claim = await this.sessions.claim(owner, input.conversationId, input.messageId,
      JSON.stringify(addsStop ? [input.publicationPreviewId, input.publicationStop] : input.action ? [input.action, input.actionId] : hasSelection ? [input.choiceId, input.placeId] : [text]));
    if (claim.kind === 'REPLAY') {
      return { status: 'OK', conversation: publicConversation(claim.session), reply: claim.reply };
    }
    if (claim.kind === 'LIMITED') return { status: claim.kind, retryAfter: claim.retryAfter };
    if (claim.kind !== 'CLAIMED') return { status: claim.kind };

    const session = claim.session;
    session.search ??= { confirmed: {} };
    let userText = text ?? 'Chọn địa điểm';
    let reply: string;
    const clarification = clarificationReply(text, session);
    if (clarification) {
      reply = clarification;
    } else try {
      delete session.destination;
      const choosingTripRole = session.chooseTripRole;
      delete session.chooseTripRole;
      const normalized = normalizeQuestion(text);
      const ambiguousTripRole = /\b(?:dang chuyen hay (?:dat|tim) chuyen|(?:dat|tim) chuyen hay dang chuyen)\b/.test(normalized);
      const publication = (choosingTripRole && /^(?:tai xe|voi vai tro tai xe)$/.test(normalized)) || (/\bdang (?:mot |1 )?chuyen\b/.test(normalized)
        && !/\b(?:khong|chang|chua)(?: muon)?(?: phai)? dang (?:mot |1 )?chuyen\b/.test(normalized)
        && !/\b(?:cach|huong dan) dang chuyen\b/.test(normalized));
      const driverSummary = /\b(?:ho so tai xe|(?:xe|phuong tien) (?:da |duoc |da duoc )?duyet)\b/.test(normalized);
      const vehicleRead = /\b(?:bao nhieu|may|nhung|cac|liet ke|danh sach) (?:chiec )?(?:xe|phuong tien)\b|\b(?:xe|phuong tien) nao\b/.test(normalized);
      const ownAccount = /\b(?:cua (?:toi|minh)|(?:toi|minh) (?:co|da|duoc|dang|la))\b/.test(normalized);
      const accountProfile = /^(?:ho so tai khoan|ho so ca nhan)$/.test(normalized) ||
        (ownAccount && /\b(?:ho so tai khoan|ho so ca nhan|thong tin (?:tai khoan|ca nhan)|xac minh danh tinh)\b/.test(normalized));
      const accountRatings = ownAccount && /\b(?:diem danh gia|duoc danh gia|danh gia cua|bao nhieu sao|may sao)\b/.test(normalized);
      const unclearProfile = ownAccount && /\bho so\b/.test(normalized) &&
        !driverSummary && !accountProfile && !accountRatings;
      const role = requestedTripRole(text);
      const previousScope = session.bookingRead?.prompt?.scope ?? session.bookingRead?.page?.scope;
      const roleOnly = role && /^(?:(?:lay|xem) )?(?:(?:chi|moi) )?(?:hanh khach|khach|tai xe)(?: thoi)?$/.test(normalizeQuestion(text));
      const requestedScope = personalTripQuestion(text) ??
        (roleOnly && previousScope !== 'RECURRING' ? previousScope : undefined);
      if (text) delete session.bookingRead;
      const help = publication || driverSummary || vehicleRead || accountProfile || accountRatings || unclearProfile ? undefined
        : appHelp(text) ?? (text ? await this.policy.answer(text) : undefined);
      const reopenDraft = /\b(?:xem|mo|hien thi)\b.*\b(?:nhap|xem truoc)\b/.test(normalized);
      if (addsStop) {
        userText = `Thêm điểm dừng: ${input.publicationStop.stopName}`;
        const draft = session.publicationDraft;
        if (!draft || session.publicationPreview?.id !== input.publicationPreviewId) {
          reply = 'Bản xem trước đã thay đổi. Bạn mở lại bản nháp trước khi thêm điểm dừng nhé.';
        } else if ((draft.waypoints?.length ?? 0) >= 5) {
          reply = 'Mỗi chuyến có tối đa 5 điểm dừng.';
        } else {
          const updated = { ...draft, waypoints: [...(draft.waypoints ?? []), input.publicationStop] };
          const result = await this.publication.collect(owner, updated, {});
          if (result.preview) {
            session.publicationDraft = updated;
            session.publicationPreview = result.preview;
          }
          reply = result.reply;
        }
      } else if (reopenDraft && session.publicationDraft && this.publication) {
        reply = await this.collectPublication(owner, session, '', {});
      } else if (session.publicationDraft && /\b(?:them|chen|doi|tao|co) (?:mot )?(?:diem|tram|cho) (?:dung(?: nghi)?|nghi)\b/.test(normalized) &&
          !/\bkhong (?:muon |can |co |du dinh )?(?:them|chen|doi|tao|(?:diem|tram|cho) (?:dung|nghi))\b/.test(normalized)) {
        if (this.publication) reply = await this.collectPublication(owner, session, '', {});
        else reply = 'Bạn có thể mở lại bản xem trước để chọn điểm dừng.';
      } else if (vehicleRead) {
        this.clearSearch(session);
        reply = (await this.driverRead.answer(owner, 'VEHICLES')).reply;
      } else if (publication && /\bdinh ky\b/.test(normalized)) {
        delete session.publicationDraft;
        delete session.publicationPreview;
        this.clearSearch(session);
        session.destination = 'PUBLISH';
        reply = 'Chat hỗ trợ chuyến lẻ. Bạn có thể đăng chuyến định kỳ trong màn hình Đăng chuyến.';
      } else if (ambiguousTripRole) {
        reply = this.askTripRole(session);
      } else if (choosingTripRole && /^(?:tim chuyen|tim chuyen di chung|hanh khach)$/.test(normalized)) {
        session.intent = 'SEARCH_TRIPS';
        reply = await this.progress(owner, session);
      } else if (!publication && (accountProfile || accountRatings)) {
        const account = await this.driverRead.account(owner, accountProfile, accountRatings);
        this.clearSearch(session);
        reply = driverSummary ? `${account}\n${(await this.driverRead.answer(owner, 'SUMMARY')).reply}` : account;
      } else if (publication || driverSummary) {
        reply = await this.answerDriverRequest(owner, session, publication ? 'PUBLISH' : 'SUMMARY', text);
      } else if (unclearProfile) {
        this.clearSearch(session);
        reply = 'Bạn muốn xem hồ sơ tài khoản hay hồ sơ tài xế của mình?';
      } else if (help) {
        reply = help;
      } else if (requestedScope) {
        reply = this.askBookingConsent(session, requestedScope, role);
      } else if (session.publicationDraft && text && /^(?:huy dang chuyen|dung dang chuyen|tim chuyen)$/.test(normalized)) {
        delete session.publicationDraft;
        delete session.publicationPreview;
        if (normalized === 'tim chuyen') {
          session.intent = 'SEARCH_TRIPS';
          reply = await this.progress(owner, session);
        } else {
          reply = 'Mình đã bỏ bản nháp đăng chuyến.';
        }
      } else if (session.publicationDraft && text && this.publication) {
        reply = await this.collectPublication(owner, session, text);
      } else if (input.action) {
        const outcome = await this.readBookingTurn(owner, session, input);
        userText = outcome.label;
        reply = outcome.reply;
      } else if (hasSelection) {
        const publicationChoice = session.publicationDraft?.choices;
        const publicationPlace = publicationChoice?.id === input.choiceId &&
          publicationChoice.options.find(option => option.placeId === input.placeId);
        const selected = session.search.choice?.options.find(option => option.placeId === input.placeId);
        if (publicationPlace && this.publication) {
          const draft = session.publicationDraft;
          draft.places = { ...draft.places, [publicationChoice.field]: publicationPlace };
          delete draft.choices;
          userText = publicationPlace.label;
          reply = await this.collectPublication(owner, session, '', {});
        } else if (await this.search.select(session.search, input.choiceId, input.placeId)) {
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
          const fallback = matches.length && interpretation.status === 'UNAVAILABLE'
            ? answerAssistantResultQuestion(session.search, text) : undefined;
          reply = fallback ?? await this.followUp(owner, session, interpretation, role, normalized);
        }
        }
      }
    } catch {
      reply = 'Chưa thể tra cứu ngay. Bạn có thể thử lại hoặc mở Tìm chuyến.';
    }
    if (!clarification) session.lastSubstantiveReply = reply;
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

  private async answerDriverRequest(owner: string, session: AssistantSession, request: 'PUBLISH' | 'SUMMARY', text = '', patch?: PublicationPatch) {
    this.clearSearch(session);
    delete session.bookingRead;
    const result = await this.driverRead.answer(owner, request);
    if (request === 'PUBLISH' && result.destination === 'PUBLISH' && this.publication) {
      session.publicationDraft ??= { values: {} };
      return this.collectPublication(owner, session, text, patch);
    }
    session.destination = result.destination;
    return result.reply;
  }

  private async collectPublication(owner: string, session: AssistantSession, text: string, patch?: PublicationPatch) {
    if (text && !patch) {
      const values = session.publicationDraft.values;
      const interpreted = await this.interpreter.interpret({
        text,
        activeIntent: 'PUBLISH_TRIP',
        publicationDraft: {
          origin: values['diem di'], destination: values['diem den'],
          departure: values.gio, vehicle: values.xe,
          seats: values.ghe ? Number(values.ghe) : undefined,
          rate: values.gia ? Number(values.gia) : undefined,
        },
        vietnamNow: new Date(Date.now() + 7 * 3600000).toISOString().replace('Z', '+07:00'),
      });
      if (interpreted.status === 'UNAVAILABLE') return 'Mình chưa kết nối được bộ hiểu tiếng Việt. Bản nháp vẫn còn, bạn thử gửi lại nhé.';
      if (interpreted.status === 'OUT_OF_SCOPE') return `${interpreted.scopeReply ?? scopeFallback} Bản nháp đăng chuyến vẫn còn.`;
      if (interpreted.status === 'AMBIGUOUS') {
        return interpreted.reason === 'AMBIGUOUS_PICKUP' ? 'Bạn muốn xuất phát từ địa chỉ nào?'
          : interpreted.reason === 'AMBIGUOUS_DESTINATION' ? 'Bạn muốn đến địa chỉ nào?'
          : interpreted.reason === 'AMBIGUOUS_TIME' ? 'Bạn muốn khởi hành vào ngày nào, lúc mấy giờ?'
          : 'Bạn đang muốn sửa bản nháp đăng chuyến hay hỏi về một việc khác?';
      }
      if (interpreted.intent !== 'PUBLISH_TRIP') {
        if (interpreted.intent === 'SEARCH_TRIPS') {
          delete session.publicationDraft;
          delete session.publicationPreview;
        }
        return this.followUp(owner, session, interpreted);
      }
      patch = interpreted.publicationPatch ?? {};
      const unchangedTime = patch.departure === values.gio && Object.keys(patch).length === 1;
      if ((Object.keys(patch).length === 0 || unchangedTime) && values.gio && values['diem di'] &&
          values['diem den'] && values.xe && values.ghe && values.gia && values.duyet) {
        return `Mình chưa xác định được thay đổi bạn muốn. Giờ hiện tại trong bản nháp là ${values.gio}. Nếu muốn đổi giờ, bạn cho mình biết giờ mới là sáng hay tối nhé.`;
      }
    }
    const result = await this.publication.collect(owner, session.publicationDraft, patch ?? {});
    session.publicationPreview = result.preview;
    return result.reply;
  }

  private clearSearch(session: AssistantSession) {
    delete session.pendingField;
    delete session.intent;
    session.draft = {};
    session.search = { confirmed: {} };
  }

  private askTripRole(session: AssistantSession) {
    this.clearSearch(session);
    session.chooseTripRole = true;
    return 'Bạn muốn đăng chuyến với vai trò tài xế hay tìm ghế đi chung với vai trò hành khách?';
  }

  private async followUp(owner: string, session: AssistantSession, result: InterpretationResult, role?: AssistantTripRole, normalized = ''): Promise<string> {
    if (result.status === 'UNAVAILABLE') {
      const pending = session.pendingField;
      return pending && !session.bookingRead
        ? `Mình chưa hiểu câu vừa rồi. ${questions[pending]}`
        : 'Mình chưa hiểu câu vừa rồi. Bạn có thể diễn đạt lại hoặc chọn một mục bên dưới. Bạn muốn mình giúp gì tiếp?';
    }
    if (result.status === 'OUT_OF_SCOPE') return result.scopeReply ?? scopeFallback;
    if (result.status === 'AMBIGUOUS') {
      if (result.reason === 'AMBIGUOUS_INTENT') {
        if (/\bchuyen\b/.test(normalized)) {
          return this.askTripRole(session);
        }
        return 'Bạn muốn đăng chuyến với vai trò tài xế, tìm ghế đi chung hay xem thông tin của mình?';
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
    if (result.intent === 'PUBLISH_TRIP' || result.intent === 'DRIVER_SUMMARY') {
      return this.answerDriverRequest(owner, session, result.intent === 'PUBLISH_TRIP' ? 'PUBLISH' : 'SUMMARY', '', result.publicationPatch);
    }
    if (result.intent === 'RESULT_DETAILS') return 'Bạn muốn hỏi chuyến số mấy?';
    if (result.intent !== 'SEARCH_TRIPS') {
      const scope = result.intent === 'VIEW_UPCOMING' ? 'UPCOMING'
        : result.intent === 'VIEW_RECURRING' ? 'RECURRING' : 'HISTORY';
      return this.askBookingConsent(session, scope, role);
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

  private askBookingConsent(session: AssistantSession, scope: BookingReadScope, role?: AssistantTripRole): string {
    if (session.search) delete session.search.detailQuestion;
    session.bookingRead = { prompt: { id: randomUUID(), scope, includesDriverTrips: true, role } };
    if (scope === 'RECURRING') {
      return 'Bạn có đồng ý hiển thị các đăng ký định kỳ và ngày đã có đặt chỗ sắp tới của mình trong chat không?';
    }
    const trips = role === 'DRIVER' ? 'chuyến bạn đã đăng'
      : role === 'PASSENGER' ? 'đặt chỗ của bạn' : 'đặt chỗ và chuyến bạn đã đăng';
    return `Bạn có đồng ý hiển thị ${scope === 'HISTORY' ? 'lịch sử ' : ''}${trips}${scope === 'UPCOMING' ? ' sắp tới' : ''} trong chat không?`;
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
    if (consent && scope !== 'RECURRING' && !prompt.includesDriverTrips) {
      return { label: 'Đồng ý', reply: this.askBookingConsent(session, scope) };
    }
    const cursor = next ? current.next.cursor : undefined;
    const recurring = scope === 'RECURRING' ? await this.bookingReads.recurring(owner, cursor) : undefined;
    const bookings = recurring ? undefined : prompt?.role
      ? await this.bookingReads.page(owner, scope, cursor, prompt.role)
      : await this.bookingReads.page(owner, scope, cursor);
    const page = recurring ?? bookings!;
    session.bookingRead = {
      page: { scope, items: page.items, driverItems: bookings?.driverItems, recurringItems: recurring?.recurringItems,
        next: page.cursor ? { id: randomUUID(), cursor: page.cursor } : undefined },
    };
    return {
      label: consent ? 'Đồng ý' : 'Xem thêm',
      reply: recurring?.reply ?? (scope === 'UPCOMING'
        ? (page.items.length || bookings?.driverItems?.length ? 'Đây là các chuyến sắp tới của bạn.' : 'Bạn chưa có chuyến sắp tới.')
        : (page.items.length || bookings?.driverItems?.length ? 'Đây là lịch sử chuyến đi của bạn.' : 'Bạn chưa có lịch sử chuyến đi.')),
    };
  }
}
