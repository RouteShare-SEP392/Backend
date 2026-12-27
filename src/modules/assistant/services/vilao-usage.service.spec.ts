import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VilaoUsageService } from './vilao-usage.service';

const metrics = {
  total_requests: 2,
  success_requests: 1,
  failed_requests: 1,
  input_tokens: 10,
  output_tokens: 5,
  cache_read_tokens: 100,
  total_tokens: 115,
  total_cost: 12.34,
  avg_latency_ms: 400,
  avg_ttft_ms: 200,
};

describe('VilaoUsageService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('uses the configured consumer key and preserves provider totals over the chart rounding', async () => {
    const fetchMock = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(Response.json({ summary: metrics }))
      .mockResolvedValueOnce(Response.json({ timeseries: { points: [
        { timestamp: '2026-12-20T00:00:00Z', ...metrics, total_cost: 12.35 },
      ] } }));
    const service = new VilaoUsageService(new ConfigService({ VILAO_API_KEY: 'sk-test' }));
    const result = await service.overview(30);

    const [summary, daily] = fetchMock.mock.calls;
    expect(new URL(String(summary[0])).pathname).toBe('/v1/usage/summary');
    expect(new URL(String(daily[0])).pathname).toBe('/v1/usage/timeseries');
    for (const [url, options] of [summary, daily]) {
      const query = new URL(String(url)).searchParams;
      expect(query.get('from')).toBe(result.from);
      expect(query.get('to')).toBe(result.to);
      expect(options?.headers).toMatchObject({ Authorization: 'Bearer sk-test' });
      expect(options?.redirect).toBe('error');
    }
    expect(result.summary).toMatchObject({ requests: 2, costVnd: 12.34, totalTokens: 115, cacheReadTokens: 100 });
    expect(result.daily[0]).toMatchObject({ date: '2026-12-20', costVnd: 12.35 });
  });

  it('reports unavailable history instead of rendering missing provider figures as zero', async () => {
    jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(Response.json({ summary: { ...metrics, total_cost: null } }))
      .mockResolvedValueOnce(Response.json({ timeseries: { points: [] } }));
    const service = new VilaoUsageService(new ConfigService({ VILAO_API_KEY: 'sk-test' }));
    await expect(service.overview(7)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
