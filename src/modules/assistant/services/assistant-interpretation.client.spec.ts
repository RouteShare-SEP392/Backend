import { ConfigService } from '@nestjs/config';
import { AssistantInterpretationClient } from './assistant-interpretation.client';
import { AssistantUsageService } from './assistant-usage.service';

describe('AssistantInterpretationClient', () => {
  const usage = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AssistantUsageService;
  const input = { text: 'Tìm hai ghế đi Biên Hòa', vietnamNow: '2026-11-25T08:00:00+07:00' };

  afterEach(() => jest.restoreAllMocks());

  it('accepts an out-of-scope reply and rejects it on actionable results', async () => {
    const scopeReply = 'Mình chưa thể viết ứng dụng todo list. Mình có thể giúp bạn tìm chuyến trên RouteShare.';
    const fetch = jest.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ status: 'OUT_OF_SCOPE', scopeReply }))
      .mockResolvedValueOnce(Response.json({ status: 'INTERPRETED', intent: 'SEARCH_TRIPS', scopeReply }));
    const client = new AssistantInterpretationClient(new ConfigService({
      ASSISTANT_INTERPRETER_URL: 'http://localhost:8100',
      ASSISTANT_INTERNAL_SECRET: 'x'.repeat(32),
    }), usage);
    const turn = { ...input, text: 'Viết cho tôi code app todo list' };
    await expect(client.interpret(turn)).resolves.toEqual({ status: 'OUT_OF_SCOPE', scopeReply });
    await expect(client.interpret(turn)).resolves.toEqual({ status: 'UNAVAILABLE' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('sends only interpretation input using the internal service credential', async () => {
    const payload = { status: 'INTERPRETED', intent: 'SEARCH_TRIPS', patch: { seatsNeeded: 2 } };
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(payload));
    const client = new AssistantInterpretationClient(new ConfigService({
      ASSISTANT_INTERPRETER_URL: 'http://localhost:8100',
      ASSISTANT_INTERNAL_SECRET: 'x'.repeat(32),
    }), usage);
    await expect(client.interpret(input)).resolves.toEqual(payload);
    expect(fetch).toHaveBeenCalledWith('http://localhost:8100/internal/v1/interpret', expect.objectContaining({
      redirect: 'error',
      headers: { 'content-type': 'application/json', 'x-assistant-service-key': 'x'.repeat(32) },
      body: JSON.stringify(input),
    }));
  });

  it('rejects returned fields outside the interpretation contract', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      status: 'INTERPRETED', intent: 'SEARCH_TRIPS', patch: { bookingId: 'untrusted' },
    }));
    const client = new AssistantInterpretationClient(new ConfigService({
      ASSISTANT_INTERPRETER_URL: 'http://localhost:8100',
      ASSISTANT_INTERNAL_SECRET: 'x'.repeat(32),
    }), usage);
    await expect(client.interpret(input)).resolves.toEqual({ status: 'UNAVAILABLE' });
  });
});
