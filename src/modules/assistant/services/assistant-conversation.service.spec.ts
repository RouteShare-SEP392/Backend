import { ConfigService } from '@nestjs/config';
import { AssistantConversationService } from './assistant-conversation.service';
import { AssistantInterpretationClient } from './assistant-interpretation.client';
import { AssistantSessionService } from './assistant-session.service';
import { AssistantSearchService } from './assistant-search.service';
import { AssistantBookingReadService } from './assistant-booking-read.service';

describe('AssistantConversationService', () => {
  it('reads bookings only after accepting the current scope prompt', async () => {
    const session = { id: 'conversation', draft: {}, messages: [], processed: {} };
    const sessions = {
      claim: jest.fn().mockResolvedValue({ kind: 'CLAIMED', session, token: 'lease', fingerprint: 'hash' }),
      finish: jest.fn().mockResolvedValue(true),
    };
    const reads = { page: jest.fn().mockResolvedValue({ items: [], cursor: 'owner-cursor' }) };
    const service = new AssistantConversationService(
      new ConfigService({ ASSISTANT_CHAT_ENABLED: true }),
      sessions as unknown as AssistantSessionService,
      {} as AssistantInterpretationClient,
      {} as AssistantSearchService,
      reads as unknown as AssistantBookingReadService,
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
    const service = new AssistantConversationService(
      new ConfigService({ ASSISTANT_CHAT_ENABLED: true }),
      sessions as unknown as AssistantSessionService,
      interpreter as unknown as AssistantInterpretationClient,
      new AssistantSearchService({} as never, {} as never, { createLoader: jest.fn() } as never),
      {} as AssistantBookingReadService,
    );
    const result = await service.send('user', {
      conversationId: session.id, messageId: 'message', text: 'Tìm hai ghế đi Biên Hòa',
    });
    expect(result).toMatchObject({ status: 'OK', reply: 'Bạn muốn đón ở đâu?' });
    expect(sessions.finish).toHaveBeenCalledWith('user', expect.objectContaining({
      pendingField: 'PICKUP', draft: { destinationText: 'Biên Hòa', seatsNeeded: 2 },
    }), 'lease');
  });
});
