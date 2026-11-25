import { ConfigService } from '@nestjs/config';
import { AssistantConversationService } from './assistant-conversation.service';
import { AssistantInterpretationClient } from './assistant-interpretation.client';
import { AssistantSessionService } from './assistant-session.service';
import { AssistantSearchService } from './assistant-search.service';

describe('AssistantConversationService', () => {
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
      new AssistantSearchService({} as never, {} as never),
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
