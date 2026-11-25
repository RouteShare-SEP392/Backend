import { ConfigService } from '@nestjs/config';
import { AssistantInterpretationClient } from './assistant-interpretation.client';

describe('AssistantInterpretationClient', () => {
  const input = { text: 'Tìm hai ghế đi Biên Hòa', vietnamNow: '2026-11-25T08:00:00+07:00' };

  afterEach(() => jest.restoreAllMocks());

  it('sends only interpretation input using the internal service credential', async () => {
    const payload = { status: 'INTERPRETED', intent: 'SEARCH_TRIPS', patch: { seatsNeeded: 2 } };
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(payload));
    const client = new AssistantInterpretationClient(new ConfigService({
      ASSISTANT_INTERPRETER_URL: 'http://localhost:8100',
      ASSISTANT_INTERNAL_SECRET: 'x'.repeat(32),
    }));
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
    }));
    await expect(client.interpret(input)).resolves.toEqual({ status: 'UNAVAILABLE' });
  });
});
