import { ConfigService } from '@nestjs/config';
import { AssistantConversationService } from './assistant-conversation.service';
import { AssistantInterpretationClient } from './assistant-interpretation.client';
import { AssistantSessionService } from './assistant-session.service';
import { AssistantSearchService } from './assistant-search.service';
import { AssistantBookingReadService } from './assistant-booking-read.service';

jest.mock('../../trips/services/trips.service', () => ({ TripsService: class {} }));
import { AssistantPolicyService } from './assistant-policy.service';
import { AssistantDriverReadService } from './assistant-driver-read.service';

describe('AssistantConversationService', () => {
  it('reads bookings only after accepting the current scope prompt', async () => {
    const session = { id: 'conversation', draft: {}, messages: [], processed: {} };
    const sessions = {
      claim: jest.fn().mockResolvedValue({ kind: 'CLAIMED', session, token: 'lease', fingerprint: 'hash' }),
      finish: jest.fn().mockResolvedValue(true),
    };
    const reads = {
      page: jest.fn().mockResolvedValue({ items: [], cursor: 'owner-cursor' }),
      recurring: jest.fn().mockResolvedValue({ items: [], reply: 'Bạn chưa có đăng ký chuyến định kỳ.' }),
    };
    const service = new AssistantConversationService(
      new ConfigService({ ASSISTANT_CHAT_ENABLED: true }),
      sessions as unknown as AssistantSessionService,
      {} as AssistantInterpretationClient,
      {} as AssistantSearchService,
      reads as unknown as AssistantBookingReadService,
      { answer: jest.fn() } as unknown as AssistantPolicyService,
      { answer: jest.fn().mockResolvedValue({ reply: 'Bạn có thể đăng chuyến.', destination: 'PUBLISH' }) } as unknown as AssistantDriverReadService,
    );
    const send = (input: Parameters<typeof service.send>[1]['action'], actionId?: string) =>
      service.send('owner', { conversationId: session.id, messageId: 'message', action: input, actionId });
    const upcoming = await send('VIEW_UPCOMING');
    const history = await send('VIEW_HISTORY');
    await send('ACCEPT_BOOKING_READ', upcoming.conversation.bookingReadPrompt.id);
    expect(reads.page).not.toHaveBeenCalled();
    const accepted = await send('ACCEPT_BOOKING_READ', history.conversation.bookingReadPrompt.id);
    expect(reads.page).toHaveBeenCalledWith('owner', 'HISTORY', undefined);
    await send('NEXT_BOOKINGS', accepted.conversation.bookingReadPage.nextId);
    expect(reads.page).toHaveBeenLastCalledWith('owner', 'HISTORY', 'owner-cursor');

    const driverOnly = await service.send('owner', {
      conversationId: session.id, messageId: 'role', text: 'Chỉ tài xế thôi',
    });
    expect(driverOnly.conversation.bookingReadPrompt.scope).toBe('HISTORY');
    await send('ACCEPT_BOOKING_READ', driverOnly.conversation.bookingReadPrompt.id);
    expect(reads.page).toHaveBeenLastCalledWith('owner', 'HISTORY', undefined, 'DRIVER');

    const passengerOnly = await service.send('owner', {
      conversationId: session.id, messageId: 'upcoming-passenger', text: 'Xem chuyến đi sắp tới, chỉ khách thôi',
    });
    const passengerPage = await send('ACCEPT_BOOKING_READ', passengerOnly.conversation.bookingReadPrompt.id);
    expect(reads.page).toHaveBeenLastCalledWith('owner', 'UPCOMING', undefined, 'PASSENGER');

    const introduction = await service.send('owner', {
      conversationId: session.id, messageId: 'intro', text: 'Routeshare này là app gì vậy',
    });
    expect(introduction.reply).toContain('chia sẻ chi phí');
    expect(introduction.conversation.bookingReadPage).toBeUndefined();
    const correction = await service.send('owner', {
      conversationId: session.id, messageId: 'publish', text: 'tôi đăng chuyến chứ không phải tìm chuyến',
    });
    expect(correction.reply).toContain('đăng chuyến');
    expect(correction.conversation.destination).toBe('PUBLISH');
    expect(correction.conversation.awaitingSearchAnswer).toBe(false);
    await send('NEXT_BOOKINGS', passengerPage.conversation.bookingReadPage.nextId);
    expect(reads.page).toHaveBeenCalledTimes(4);
    const request = await service.send('owner', {
      conversationId: session.id, messageId: 'recurring', text: 'Tôi có những chuyến đi định kỳ nào',
    });
    expect(reads.recurring).not.toHaveBeenCalled();
    expect(request.conversation.bookingReadPrompt.scope).toBe('RECURRING');
    await send('ACCEPT_BOOKING_READ', request.conversation.bookingReadPrompt.id);
    expect(reads.recurring).toHaveBeenCalledWith('owner', undefined);
  });
  it('owns follow-up questions after Python returns a partial draft', async () => {
    const session = { id: 'conversation', draft: {}, messages: [], processed: {} };
    const sessions = {
      claim: jest.fn().mockResolvedValue({ kind: 'CLAIMED', session, token: 'lease', fingerprint: 'hash' }),
      finish: jest.fn().mockResolvedValue(true),
    };
    const interpreter = {
      interpret: jest.fn().mockResolvedValue({
        status: 'INTERPRETED', intent: 'SEARCH_TRIPS', patch: { destinationText: 'Biên Hòa', seatsNeeded: 2 },
      }),
    };
    const account = jest.fn().mockResolvedValue('Tên hiển thị: Nguyễn An.');
    const service = new AssistantConversationService(
      new ConfigService({ ASSISTANT_CHAT_ENABLED: true }),
      sessions as unknown as AssistantSessionService,
      interpreter as unknown as AssistantInterpretationClient,
      new AssistantSearchService({} as never, {} as never, { createLoader: jest.fn() } as never),
      {} as AssistantBookingReadService,
      { answer: jest.fn() } as unknown as AssistantPolicyService,
      { account, answer: jest.fn().mockResolvedValue({ reply: 'Bạn có thể đăng chuyến.', destination: 'PUBLISH' }) } as unknown as AssistantDriverReadService,
    );
    const result = await service.send('user', {
      conversationId: session.id, messageId: 'message', text: 'Tìm hai ghế đi Biên Hòa',
    });
    expect(result).toMatchObject({
      status: 'OK',
      reply: 'Để tìm chuyến, bạn cho mình biết điểm đón, ngày và giờ đi nhé.',
    });
    expect(sessions.finish).toHaveBeenCalledWith('user', expect.objectContaining({
      pendingField: 'PICKUP', draft: { destinationText: 'Biên Hòa', seatsNeeded: 2 },
    }), 'lease');
    const correction = await service.send('user', {
      conversationId: session.id, messageId: 'correction', text: 'tôi đăng 1 chuyến đi chứ ko phải tìm chuyến',
    });
    expect(correction.conversation).toMatchObject({ destination: 'PUBLISH', awaitingSearchAnswer: false });
    expect(interpreter.interpret).toHaveBeenCalledTimes(1);
    const ambiguous = await service.send('user', {
      conversationId: session.id, messageId: 'ambiguous', text: 'Đăng chuyến hay tìm chuyến?',
    });
    expect(ambiguous.conversation).toMatchObject({ chooseTripRole: true, awaitingSearchAnswer: false });
    const selected = await service.send('user', {
      conversationId: session.id, messageId: 'selection', text: 'hành khách',
    });
    expect(selected.reply).toBe('Để tìm chuyến, bạn cho mình biết điểm đón, điểm đến, ngày và giờ đi, số ghế nhé.');
    const repeated = await service.send('user', {
      conversationId: session.id, messageId: 'repeat', text: 'Bạn hỏi lại đi',
    });
    expect(repeated.reply).toBe(selected.reply);
    expect(repeated.conversation.awaitingSearchAnswer).toBe(true);
    Object.assign(session, {
      lastSubstantiveReply: 'Trùng lịch: tài xế hoặc phương tiện bận từ 06:35 01/12/2026 đến 07:16 01/12/2026, cần khoảng đệm 30 phút giữa các chuyến.',
    });
    const explanation = await service.send('user', {
      conversationId: session.id, messageId: 'explain', text: 'Sao lại trùng lịch?',
    });
    expect(explanation.reply).toContain('07:16 01/12/2026 ít nhất 30 phút');
    expect(explanation.reply).toContain('giữ các thông tin còn lại');
    const publicationDraft = { values: { 'diem di': 'Công viên Gia Định' } };
    Object.assign(session, { publicationDraft });
    const restStop = await service.send('user', {
      conversationId: session.id, messageId: 'rest-stop', text: 'Tôi muốn thêm điểm nghỉ',
    });
    expect(restStop.reply).toContain('bản xem trước để chọn điểm nghỉ');
    expect(session).toMatchObject({ publicationDraft });
    const ambiguousProfile = await service.send('user', {
      conversationId: session.id, messageId: 'profile', text: 'Cho tôi xem hồ sơ của tôi',
    });
    expect(ambiguousProfile.reply).toBe('Bạn muốn xem hồ sơ tài khoản hay hồ sơ tài xế của mình?');
    expect(ambiguousProfile.conversation.awaitingSearchAnswer).toBe(false);
    const profile = await service.send('user', {
      conversationId: session.id, messageId: 'profile-choice', text: 'Hồ sơ tài khoản',
    });
    expect(profile.reply).toBe('Tên hiển thị: Nguyễn An.');
    expect(account).toHaveBeenCalledWith('user', true, false);
    expect(interpreter.interpret).toHaveBeenCalledTimes(1);
  });
});
