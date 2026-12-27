import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AssistantUsageService, readUsage } from './assistant-usage.service';

describe('Assistant usage', () => {
  const prices = JSON.stringify({ test: { input: 2, cachedInput: 1, output: 4 } });
  const header = JSON.stringify({ source: 'model', model: 'test', inputTokens: 1000, cachedInputTokens: 200, outputTokens: 100 });

  it('prices reported input, cached input and output without counting cached tokens twice', () => {
    expect(readUsage(header, prices)).toEqual({ source: 'model', model: 'test', input: 1000, output: 100, cached: 200, cost: 0.0022 });
  });

  it('distinguishes unknown rates and missing metadata from free local interpretation', () => {
    expect(readUsage(header, '{}').cost).toBeNull();
    expect(readUsage(null, prices)).toMatchObject({ source: 'unknown', cost: null, input: null });
    expect(readUsage('{"source":"local"}', prices)).toMatchObject({ cost: 0, input: 0, output: 0 });
    expect(readUsage('{"source":"model","model":"test","inputTokens":1000,"outputTokens":100}', prices).cost).toBeNull();
  });

  it('retains usage on failed interpretations and rejects unbounded reporting periods', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const service = new AssistantUsageService({ query } as unknown as DataSource, new ConfigService({ ASSISTANT_PRICING_USD_PER_MILLION: prices }));
    await service.record(header, false, 200);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO assistant_usage'), ['model', 'test', false, 1000, 100, 200, 0.0022, 200]);
    expect(() => service.overview(91)).toThrow();
    await service.overview(7);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('Asia/Ho_Chi_Minh'), [7]);
  });
});
