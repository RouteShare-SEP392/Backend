import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const VILAO_USAGE_URL = 'https://api.vilao.ai/v1/usage/';
const metrics = {
  requests: 'total_requests',
  successes: 'success_requests',
  failures: 'failed_requests',
  inputTokens: 'input_tokens',
  outputTokens: 'output_tokens',
  cacheReadTokens: 'cache_read_tokens',
  totalTokens: 'total_tokens',
  costVnd: 'total_cost',
  averageLatencyMs: 'avg_latency_ms',
  averageTtftMs: 'avg_ttft_ms',
} as const;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid ViLao record');
  return value as Record<string, unknown>;
}

function amount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('Invalid ViLao metric');
  return value;
}

function readMetrics(record: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(metrics).map(([field, key]) => [field, amount(record[key])])) as Record<keyof typeof metrics, number>;
}

@Injectable()
export class VilaoUsageService {
  constructor(private readonly config: ConfigService) {}

  async overview(days: number) {
    if (!Number.isInteger(days) || days < 1 || days > 90) throw new BadRequestException('Khoảng thời gian không hợp lệ.');
    const key = this.config.get<string>('VILAO_API_KEY')?.trim();
    if (!key) throw new ServiceUnavailableException('Chưa cấu hình key ViLao để đọc lịch sử sử dụng.');

    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days + 1));
    const from = start.toISOString();
    const to = now.toISOString();
    const query = new URLSearchParams({ from, to });
    try {
      const [totals, chart] = await Promise.all([
        this.read('summary', query, key),
        this.read('timeseries', new URLSearchParams({ from, to, granularity: 'day', range: 'custom' }), key),
      ]);
      const points = object(chart.timeseries).points;
      if (!Array.isArray(points)) throw new Error('Invalid ViLao series');
      const daily = points.map(value => {
        const point = object(value);
        if (typeof point.timestamp !== 'string' || !Number.isFinite(Date.parse(point.timestamp))) throw new Error('Invalid ViLao date');
        return { date: new Date(point.timestamp).toISOString().slice(0, 10), ...readMetrics(point) };
      }).sort((a, b) => a.date.localeCompare(b.date));
      return { from, to, summary: readMetrics(object(totals.summary)), daily };
    } catch {
      throw new ServiceUnavailableException('Không lấy được lịch sử từ ViLao. Vui lòng thử lại hoặc kiểm tra cấu hình key.');
    }
  }

  private async read(endpoint: string, query: URLSearchParams, key: string) {
    const response = await fetch(`${VILAO_USAGE_URL}${endpoint}?${query}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error('ViLao history unavailable');
    return object(await response.json());
  }
}
